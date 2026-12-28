import crypto from "crypto";
import { getDb } from "./cf-env.server";
import { mapBrainFact, mapEntry, mapEntryState, placeholders, type RawRow } from "@/db/mappers";
import type { AuditSource, EntryDirection } from "@/db/types";
import type { AuthenticatedApiToken } from "./api-tokens.server";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { findMatchingPendingEntry } from "./jar-planning";
import { getJarSettings } from "./jar-settings.server";
import { createEntry } from "./pot-ledger.server";
import { loadSubtree, resolveLink } from "./pot-scope.server";
import { matchPendingToPosted, setEntryState } from "./planning.server";

export interface ImportRowInput {
  external_id?: string | null | undefined;
  account_ref?: string | null | undefined;
  date: string;
  amount_cents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
  pending?: boolean | undefined;
  target_pot_id?: string | null | undefined;
}

export interface StagedImportResult {
  sourceId: string;
  staged: number;
  duplicates: number;
  matchedExisting: number;
  factIds: string[];
}

export function normalizeMerchant(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Cross-upload deterministic dedup key: prefers `external_id` when supplied,
 * otherwise hashes `(account_ref, direction, amount, date, normalized merchant)`.
 */
export function buildCrossUploadDedupKey(row: {
  external_id?: string | null | undefined;
  account_ref?: string | null | undefined;
  date: string;
  amount_cents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
}): string {
  if (row.external_id?.trim()) {
    return `ext:${row.external_id.trim()}`;
  }
  const key = [
    (row.account_ref ?? "").trim().toLowerCase(),
    row.direction,
    String(row.amount_cents),
    row.date,
    normalizeMerchant(row.merchant ?? row.note),
  ].join("|");
  return `fp:${crypto.createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
}

export function suggestPotFromMerchantRules(
  merchant: string | null | undefined,
  rules: Array<{ merchant_pattern: string; target_pot_id: string }>,
): string | null {
  const hay = normalizeMerchant(merchant);
  if (!hay) return null;
  for (const rule of rules) {
    const pat = normalizeMerchant(rule.merchant_pattern);
    if (pat && hay.includes(pat)) return rule.target_pot_id;
  }
  return null;
}

async function getOrCreateRootBrainId(rootPotId: string): Promise<string> {
  const db = await getDb();
  const existing = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id = ? LIMIT 1`)
    .bind(rootPotId)
    .first<{ id: string }>();
  if (existing) return existing.id;

  const id = crypto.randomUUID();
  await db
    .prepare(`INSERT INTO jar_brains (id, pot_id) VALUES (?, ?) ON CONFLICT(pot_id) DO NOTHING`)
    .bind(id, rootPotId)
    .run();
  const row = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id = ? LIMIT 1`)
    .bind(rootPotId)
    .first<{ id: string }>();
  if (!row) throw new Error("Failed to initialize brain for jar");
  return row.id;
}

export async function stageIntegrationImport(
  auth: AuthenticatedApiToken,
  input: {
    batchLabel?: string | undefined;
    rows: ImportRowInput[];
    source?: AuditSource | undefined;
  },
): Promise<StagedImportResult> {
  if (input.rows.length === 0) {
    throw new Error("Provide at least one row to import");
  }
  if (input.rows.length > 500) {
    throw new Error("At most 500 rows per import batch");
  }

  const db = await getDb();
  const tree = await loadSubtree(auth.rootPotId);
  const treeIds = tree.map((p) => p.id);
  const treeIdSet = new Set(treeIds);
  const brainId = await getOrCreateRootBrainId(auth.rootPotId);

  const ph = placeholders(treeIds.length);
  const [rulesRes, existingFactsRes, existingEntriesRes, existingStatesRes] = await Promise.all([
    db
      .prepare(`SELECT merchant_pattern, target_pot_id FROM merchant_pot_rules WHERE root_pot_id = ?`)
      .bind(auth.rootPotId)
      .all<{ merchant_pattern: string; target_pot_id: string }>(),
    db
      .prepare(
        `SELECT id, dedup_key, external_id, account_ref, amount, entry_date, direction, merchant, status
         FROM brain_facts
         WHERE brain_id = ? AND status IN ('pending', 'booking', 'booked')`,
      )
      .bind(brainId)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM entries
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL AND transfer_pot_id IS NULL`,
      )
      .bind(...treeIds)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT es.* FROM entry_states es
         JOIN entries e ON e.id = es.entry_id
         WHERE e.pot_id IN (${ph}) AND e.deleted_at IS NULL`,
      )
      .bind(...treeIds)
      .all<RawRow>(),
  ]);

  const merchantRules = rulesRes.results ?? [];
  const existingFacts = existingFactsRes.results ?? [];
  const existingByDedup = new Map<string, string>();
  const existingByExternal = new Map<string, string>();
  for (const f of existingFacts) {
    const id = String(f["id"]);
    existingByDedup.set(String(f["dedup_key"]), id);
    if (f["external_id"]) existingByExternal.set(String(f["external_id"]), id);
  }

  const entries = (existingEntriesRes.results ?? []).map(mapEntry);
  const stateByEntryId = new Map(
    (existingStatesRes.results ?? []).map((r) => {
      const s = mapEntryState(r);
      return [s.entry_id, s] as const;
    }),
  );
  const entryByExternal = new Map<string, string>();
  for (const [entryId, st] of stateByEntryId.entries()) {
    if (st.external_id) entryByExternal.set(st.external_id, entryId);
  }

  const pendingEntries = entries
    .filter((e) => stateByEntryId.get(e.id)?.state === "pending")
    .map((e) => ({
      entryId: e.id,
      amountCents: e.amount,
      entryDate: e.entry_date,
      accountRef: stateByEntryId.get(e.id)?.account_ref ?? null,
      note: e.note,
    }));

  const payloadJson = JSON.stringify(input.rows);
  const batchHash = crypto
    .createHash("sha256")
    .update(`${auth.tokenId}:${Date.now()}:${payloadJson}`)
    .digest("hex");
  const sourceId = crypto.randomUUID();
  const filename = input.batchLabel?.trim() || `import-${new Date().toISOString().slice(0, 10)}.json`;

  await db
    .prepare(
      `INSERT INTO brain_sources (
         id, brain_id, uploaded_by, source_kind, pushed_by_token_id,
         filename, mime, byte_size, sha256, storage_path, status, index_status, fact_count
       )
       VALUES (?, ?, NULL, 'integration', ?, ?, 'application/json', ?, ?, ?, 'ready', 'ready', ?)`,
    )
    .bind(
      sourceId,
      brainId,
      auth.tokenId,
      filename,
      Math.max(1, payloadJson.length),
      batchHash,
      `integration://${sourceId}`,
      input.rows.length,
    )
    .run();

  const factIds: string[] = [];
  let duplicates = 0;
  let matchedExisting = 0;

  for (const row of input.rows) {
    const extId = row.external_id?.trim() || null;
    const baseDedup = buildCrossUploadDedupKey(row);
    const dupFactId =
      (extId ? existingByExternal.get(extId) : undefined) ?? existingByDedup.get(baseDedup) ?? null;

    if (dupFactId) {
      duplicates += 1;
      continue;
    }

    // Check against existing ledger entries (external_id first, then pending match or exact posted match)
    let matchedEntryId: string | null = (extId ? entryByExternal.get(extId) : undefined) ?? null;
    if (!matchedEntryId && !row.pending) {
      const pendingHit = findMatchingPendingEntry(
        {
          amountCents: row.amount_cents,
          entryDate: row.date,
          accountRef: row.account_ref ?? null,
          note: row.merchant ?? row.note ?? null,
        },
        pendingEntries,
      );
      if (pendingHit) {
        matchedEntryId = pendingHit.entryId;
      }
    }
    if (!matchedEntryId) {
      const exactHit = entries.find(
        (e) =>
          e.direction === row.direction &&
          e.amount === row.amount_cents &&
          e.entry_date === row.date &&
          (stateByEntryId.get(e.id)?.state ?? "posted") === "posted",
      );
      if (exactHit) matchedEntryId = exactHit.id;
    }
    if (matchedEntryId) matchedExisting += 1;

    const targetPotId =
      row.target_pot_id && treeIdSet.has(row.target_pot_id)
        ? row.target_pot_id
        : (suggestPotFromMerchantRules(row.merchant ?? row.note, merchantRules) ?? auth.rootPotId);

    const factId = crypto.randomUUID();
    const entryState = row.pending ? "pending" : "posted";

    await db
      .prepare(
        `INSERT INTO brain_facts (
           id, brain_id, source_id, kind, status, direction, amount, entry_date,
           merchant, note, person_id, target_pot_id, raw, dedup_key,
           matched_entry_id, entry_state, external_id, account_ref, duplicate_of
         )
         VALUES (?, ?, ?, 'upload', 'pending', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .bind(
        factId,
        brainId,
        sourceId,
        row.direction,
        row.amount_cents,
        row.date,
        row.merchant ?? null,
        row.note ?? row.merchant ?? null,
        targetPotId,
        JSON.stringify(row),
        baseDedup,
        matchedEntryId,
        entryState,
        extId,
        row.account_ref ?? null,
      )
      .run();

    existingByDedup.set(baseDedup, factId);
    if (extId) existingByExternal.set(extId, factId);
    factIds.push(factId);
  }

  await buildAuditStatement(db, {
    rootPotId: auth.rootPotId,
    actor: `token:${auth.tokenId}`,
    source: input.source ?? "import",
    action: "create",
    entity: "import_batch",
    entityId: sourceId,
    after: {
      token_name: auth.tokenName,
      staged: factIds.length,
      duplicates,
      matched_existing: matchedExisting,
    },
  }).run();

  return {
    sourceId,
    staged: factIds.length,
    duplicates,
    matchedExisting,
    factIds,
  };
}

export interface ReviewQueueItem {
  id: string;
  direction: EntryDirection;
  amount: number;
  entryDate: string;
  merchant: string | null;
  note: string | null;
  targetPotId: string;
  targetPotName: string;
  personId: string | null;
  entryState: "pending" | "posted";
  externalId: string | null;
  accountRef: string | null;
  matchedEntryId: string | null;
  sourceKind: "upload" | "integration";
  createdAt: string;
}

export async function listReviewQueue(linkToken: string): Promise<ReviewQueueItem[]> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = tree.map((p) => p.id);
  const nameByPot = new Map(tree.map((p) => [p.id, p.name]));

  const brainsRes = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id IN (${placeholders(treeIds.length)})`)
    .bind(...treeIds)
    .all<{ id: string }>();
  const brainIds = (brainsRes.results ?? []).map((b) => b.id);
  if (brainIds.length === 0) return [];

  const rowsRes = await db
    .prepare(
      `SELECT f.*, COALESCE(s.source_kind, 'upload') AS source_kind
       FROM brain_facts f
       LEFT JOIN brain_sources s ON s.id = f.source_id
       WHERE f.brain_id IN (${placeholders(brainIds.length)})
         AND f.status = 'pending'
       ORDER BY f.entry_date DESC, f.created_at DESC
       LIMIT 100`,
    )
    .bind(...brainIds)
    .all<RawRow>();

  return (rowsRes.results ?? []).map((r) => {
    const f = mapBrainFact(r);
    return {
      id: f.id,
      direction: f.direction,
      amount: f.amount,
      entryDate: f.entry_date,
      merchant: f.merchant,
      note: f.note,
      targetPotId: f.target_pot_id,
      targetPotName: nameByPot.get(f.target_pot_id) ?? resolved.pot.name,
      personId: f.person_id,
      entryState: (r["entry_state"] === "pending" ? "pending" : "posted") as "pending" | "posted",
      externalId: (r["external_id"] as string | null) ?? null,
      accountRef: (r["account_ref"] as string | null) ?? null,
      matchedEntryId: f.matched_entry_id,
      sourceKind: (r["source_kind"] === "integration" ? "integration" : "upload") as
        | "upload"
        | "integration",
      createdAt: f.created_at,
    };
  });
}

export async function confirmReviewFacts(
  linkToken: string,
  input: {
    factIds: string[];
    personId?: string | null | undefined;
    targetPotId?: string | undefined;
  },
): Promise<{ booked: number }> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to confirm staged imports");
  }
  if (input.factIds.length === 0) return { booked: 0 };

  const db = await getDb();
  const settings = await getJarSettings(resolved.pot.id);
  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = tree.map((p) => p.id);

  const brainsRes = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id IN (${placeholders(treeIds.length)})`)
    .bind(...treeIds)
    .all<{ id: string }>();
  const brainIds = (brainsRes.results ?? []).map((b) => b.id);
  if (brainIds.length === 0) throw new Error("No staged rows found");

  const res = await db
    .prepare(
      `SELECT * FROM brain_facts
       WHERE brain_id IN (${placeholders(brainIds.length)})
         AND id IN (${placeholders(input.factIds.length)})
         AND status = 'pending'`,
    )
    .bind(...brainIds, ...input.factIds)
    .all<RawRow>();

  const facts = (res.results ?? []).map((r) => ({
    fact: mapBrainFact(r),
    entryState: (r["entry_state"] === "pending" ? "pending" : "posted") as "pending" | "posted",
    externalId: (r["external_id"] as string | null) ?? null,
    accountRef: (r["account_ref"] as string | null) ?? null,
  }));

  let booked = 0;
  for (const { fact, entryState, externalId, accountRef } of facts) {
    const personId = input.personId ?? fact.person_id ?? null;
    if (settings.person_required && !personId) {
      throw new Error("Pick a person before confirming");
    }
    const targetPotId = input.targetPotId ?? fact.target_pot_id;
    const created = await createEntry(linkToken, {
      potId: targetPotId,
      direction: fact.direction,
      amount: fact.amount,
      personId,
      entryDate: fact.entry_date,
      note: fact.note ?? fact.merchant ?? undefined,
      auditSource: "import",
    });
    if (!created.entryId) continue;

    if (entryState === "pending" || externalId || accountRef) {
      await setEntryState(linkToken, {
        entryId: created.entryId,
        state: entryState,
        accountRef,
        externalId,
        auditSource: "import",
      });
    }

    // If this posted import matched an existing pending entry, link them automatically.
    if (entryState === "posted" && fact.matched_entry_id) {
      const matchedState = await db
        .prepare(`SELECT state FROM entry_states WHERE entry_id = ? LIMIT 1`)
        .bind(fact.matched_entry_id)
        .first<{ state: string }>();
      if (matchedState?.state === "pending") {
        try {
          await matchPendingToPosted(linkToken, {
            pendingEntryId: fact.matched_entry_id,
            postedEntryId: created.entryId,
            auditSource: "import",
          });
        } catch {
          // Keep the booked posted entry even if the pending row was already matched elsewhere.
        }
      }
    }

    await db
      .prepare(
        `UPDATE brain_facts
         SET status = 'booked', booked_entry_id = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(created.entryId, new Date().toISOString(), fact.id)
      .run();
    booked += 1;
  }

  return { booked };
}

export async function dismissReviewFacts(
  linkToken: string,
  factIds: string[],
): Promise<{ dismissed: number }> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to dismiss staged imports");
  }
  if (factIds.length === 0) return { dismissed: 0 };

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = tree.map((p) => p.id);
  const brainsRes = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id IN (${placeholders(treeIds.length)})`)
    .bind(...treeIds)
    .all<{ id: string }>();
  const brainIds = (brainsRes.results ?? []).map((b) => b.id);
  if (brainIds.length === 0) return { dismissed: 0 };

  const audit = await resolveAuditActor(resolved.link.id);
  const res = await db
    .prepare(
      `UPDATE brain_facts
       SET status = 'dismissed', updated_at = ?
       WHERE brain_id IN (${placeholders(brainIds.length)})
         AND id IN (${placeholders(factIds.length)})
         AND status = 'pending'
       RETURNING id`,
    )
    .bind(new Date().toISOString(), ...brainIds, ...factIds)
    .all<{ id: string }>();

  const dismissedIds = (res.results ?? []).map((r) => r.id);
  if (dismissedIds.length > 0) {
    await buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "reject",
      entity: "brain_fact",
      entityId: dismissedIds[0]!,
      after: { dismissed_ids: dismissedIds },
    }).run();
  }
  return { dismissed: dismissedIds.length };
}

export async function upsertMerchantPotRule(
  linkToken: string,
  input: { merchantPattern: string; targetPotId: string },
): Promise<{ ok: true }> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can manage merchant rules");

  const tree = await loadSubtree(resolved.pot.id);
  if (!tree.some((p) => p.id === input.targetPotId)) {
    throw new Error("That jar isn't part of this link");
  }
  const pattern = normalizeMerchant(input.merchantPattern);
  if (!pattern) throw new Error("Merchant pattern is required");

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO merchant_pot_rules (id, root_pot_id, merchant_pattern, target_pot_id)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(root_pot_id, merchant_pattern) DO UPDATE SET
           target_pot_id = excluded.target_pot_id`,
      )
      .bind(id, resolved.pot.id, pattern, input.targetPotId),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "merchant_pot_rule",
      entityId: pattern,
      after: { merchant_pattern: pattern, target_pot_id: input.targetPotId },
    }),
  ]);
  return { ok: true };
}
