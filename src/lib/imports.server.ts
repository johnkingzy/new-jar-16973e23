import crypto from "crypto";
import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import {
  isUniqueViolation,
  mapBrainFact,
  mapEntry,
  mapEntryState,
  placeholders,
  type RawRow,
} from "@/db/mappers";
import type { AuditSource, EntryDirection } from "@/db/types";
import type { AuthenticatedApiToken } from "./api-tokens.server";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { findMatchingPendingEntry } from "./jar-planning";
import { getJarSettings } from "./jar-settings.server";
import { createEntry } from "./pot-ledger.server";
import { loadSubtree, resolveLink } from "./pot-scope.server";
import { matchPendingToPosted, setEntryState } from "./planning.server";

const STALE_BOOKING_MS = 5 * 60 * 1000;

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
  sourceId: string | null;
  staged: number;
  duplicates: number;
  matchedExisting: number;
  factIds: string[];
}

export function normalizeMerchant(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function buildContentFingerprint(row: {
  account_ref?: string | null | undefined;
  date: string;
  amount_cents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
}): string {
  const key = [
    (row.account_ref ?? "").trim().toLowerCase(),
    row.direction,
    String(row.amount_cents),
    row.date,
    normalizeMerchant(row.merchant ?? row.note),
  ].join("|");
  return `fp:${crypto.createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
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
  return buildContentFingerprint(row);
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
    // Include ALL statuses (including 'dismissed') so dismissed rows stay suppressed and never hit UNIQUE errors.
    db
      .prepare(
        `SELECT id, dedup_key, external_id, account_ref, amount, entry_date, direction, merchant, note, status
         FROM brain_facts
         WHERE brain_id = ?`,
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
  const existingByFingerprint = new Map<string, string>();
  for (const f of existingFacts) {
    const id = String(f["id"]);
    existingByDedup.set(String(f["dedup_key"]), id);
    if (f["external_id"]) existingByExternal.set(String(f["external_id"]), id);
    const fp = buildContentFingerprint({
      account_ref: (f["account_ref"] as string | null) ?? null,
      date: String(f["entry_date"]),
      amount_cents: Number(f["amount"]),
      direction: f["direction"] as EntryDirection,
      merchant: (f["merchant"] as string | null) ?? null,
      note: (f["note"] as string | null) ?? null,
    });
    existingByFingerprint.set(fp, id);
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
      potId: e.pot_id,
      direction: e.direction,
      amountCents: e.amount,
      entryDate: e.entry_date,
      accountRef: stateByEntryId.get(e.id)?.account_ref ?? null,
      note: e.note,
    }));

  const toStage: Array<{
    factId: string;
    row: ImportRowInput;
    dedupKey: string;
    extId: string | null;
    matchedEntryId: string | null;
    targetPotId: string;
    entryState: "pending" | "posted";
  }> = [];

  let duplicates = 0;
  let matchedExisting = 0;

  for (const row of input.rows) {
    const extId = row.external_id?.trim() || null;
    const baseDedup = buildCrossUploadDedupKey(row);
    const contentFp = buildContentFingerprint(row);
    const dupFactId =
      (extId ? existingByExternal.get(extId) : undefined) ??
      existingByDedup.get(baseDedup) ??
      existingByFingerprint.get(contentFp) ??
      null;

    if (dupFactId) {
      duplicates += 1;
      continue;
    }

    let matchedEntryId: string | null = (extId ? entryByExternal.get(extId) : undefined) ?? null;
    let matchedPendingPotId: string | null = null;

    if (!matchedEntryId && !row.pending) {
      const sameDirPending = pendingEntries.filter((p) => p.direction === row.direction);
      const pendingHit = findMatchingPendingEntry(
        {
          amountCents: row.amount_cents,
          entryDate: row.date,
          accountRef: row.account_ref ?? null,
          note: row.merchant ?? row.note ?? null,
        },
        sameDirPending,
      );
      if (pendingHit) {
        matchedEntryId = pendingHit.entryId;
        matchedPendingPotId =
          sameDirPending.find((p) => p.entryId === pendingHit.entryId)?.potId ?? null;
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
        : (matchedPendingPotId ??
          suggestPotFromMerchantRules(row.merchant ?? row.note, merchantRules) ??
          auth.rootPotId);

    const factId = crypto.randomUUID();
    existingByDedup.set(baseDedup, factId);
    existingByFingerprint.set(contentFp, factId);
    if (extId) existingByExternal.set(extId, factId);

    toStage.push({
      factId,
      row,
      dedupKey: baseDedup,
      extId,
      matchedEntryId,
      targetPotId,
      entryState: row.pending ? "pending" : "posted",
    });
  }

  if (toStage.length === 0) {
    return {
      sourceId: null,
      staged: 0,
      duplicates,
      matchedExisting,
      factIds: [],
    };
  }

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
      toStage.length,
    )
    .run();

  const stagedFactIds: string[] = [];
  for (const item of toStage) {
    try {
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
          item.factId,
          brainId,
          sourceId,
          item.row.direction,
          item.row.amount_cents,
          item.row.date,
          item.row.merchant ?? null,
          item.row.note ?? item.row.merchant ?? null,
          item.targetPotId,
          JSON.stringify(item.row),
          item.dedupKey,
          item.matchedEntryId,
          item.entryState,
          item.extId,
          item.row.account_ref ?? null,
        )
        .run();
      stagedFactIds.push(item.factId);
    } catch (err) {
      if (isUniqueViolation(err)) {
        duplicates += 1;
        continue;
      }
      throw err;
    }
  }

  await db.batch([
    db
      .prepare(`UPDATE brain_sources SET fact_count = ? WHERE id = ?`)
      .bind(stagedFactIds.length, sourceId),
    buildAuditStatement(db, {
      rootPotId: auth.rootPotId,
      actor: `token:${auth.tokenId}`,
      source: input.source ?? "import",
      action: "create",
      entity: "import_batch",
      entityId: sourceId,
      after: {
        token_name: auth.tokenName,
        staged: stagedFactIds.length,
        duplicates,
        matched_existing: matchedExisting,
      },
    }),
  ]);

  return {
    sourceId,
    staged: stagedFactIds.length,
    duplicates,
    matchedExisting,
    factIds: stagedFactIds,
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
  matchedEntryState: "pending" | "posted" | null;
  sourceKind: "upload" | "integration";
  createdAt: string;
}

export async function listReviewQueue(linkToken: string): Promise<ReviewQueueItem[]> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to view the review queue");
  }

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
      `SELECT f.*, COALESCE(s.source_kind, 'upload') AS source_kind,
              es.state AS matched_state
       FROM brain_facts f
       LEFT JOIN brain_sources s ON s.id = f.source_id
       LEFT JOIN entry_states es ON es.entry_id = f.matched_entry_id
       WHERE f.brain_id IN (${placeholders(brainIds.length)})
         AND f.status = 'pending'
       ORDER BY f.entry_date DESC, f.created_at DESC
       LIMIT 100`,
    )
    .bind(...brainIds)
    .all<RawRow>();

  return (rowsRes.results ?? []).map((r) => {
    const f = mapBrainFact(r);
    const matchedStateRaw = r["matched_state"] as string | null;
    const matchedEntryState: "pending" | "posted" | null = f.matched_entry_id
      ? matchedStateRaw === "pending"
        ? "pending"
        : "posted"
      : null;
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
      matchedEntryState,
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
    treatMatchedPostedAsSame?: boolean | undefined;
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

  // Reap stale 'booking' rows (> 5 min) just like Jar Brain confirmFacts
  const staleCutoff = new Date(Date.now() - STALE_BOOKING_MS).toISOString();
  await db
    .prepare(
      `UPDATE brain_facts SET status = 'pending', updated_at = ?
       WHERE brain_id IN (${placeholders(brainIds.length)})
         AND status = 'booking'
         AND updated_at < ?`,
    )
    .bind(new Date().toISOString(), ...brainIds, staleCutoff)
    .run();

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

  const audit = await resolveAuditActor(resolved.link.id);
  let booked = 0;

  for (const { fact, entryState, externalId, accountRef } of facts) {
    const personId = input.personId ?? fact.person_id ?? null;
    if (settings.person_required && !personId) {
      throw new Error("Pick a person before confirming");
    }

    // Atomically claim the row so concurrent confirms cannot double-book
    const claimed = await db
      .prepare(
        `UPDATE brain_facts
         SET status = 'booking', updated_at = ?
         WHERE id = ? AND status = 'pending'
         RETURNING id`,
      )
      .bind(new Date().toISOString(), fact.id)
      .first<{ id: string }>();
    if (!claimed) continue;

    // If matched to an already-posted entry and treatMatchedPostedAsSame is enabled (default true),
    // link without duplicating the ledger entry.
    if (fact.matched_entry_id && (input.treatMatchedPostedAsSame ?? true)) {
      const matchedState = await db
        .prepare(`SELECT state FROM entry_states WHERE entry_id = ? LIMIT 1`)
        .bind(fact.matched_entry_id)
        .first<{ state: string }>();
      const isPostedMatch = !matchedState || matchedState.state === "posted";
      if (isPostedMatch) {
        await db.batch([
          db
            .prepare(
              `UPDATE brain_facts
               SET status = 'booked', booked_entry_id = ?, updated_at = ?
               WHERE id = ? AND status = 'booking'`,
            )
            .bind(fact.matched_entry_id, new Date().toISOString(), fact.id),
          buildAuditStatement(db, {
            rootPotId: resolved.pot.id,
            actor: audit.actor,
            source: audit.source,
            action: "confirm",
            entity: "brain_fact",
            entityId: fact.id,
            after: { booked_entry_id: fact.matched_entry_id, linked_existing: true },
          }),
        ]);
        booked += 1;
        continue;
      }
    }

    let createdEntryId: string | null = null;
    try {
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
      if (!created.entryId) throw new Error("Failed to create entry");
      createdEntryId = created.entryId;
    } catch (err) {
      // Entry was not created; release the claim back to pending.
      await db
        .prepare(
          `UPDATE brain_facts SET status = 'pending', updated_at = ?
           WHERE id = ? AND status = 'booking'`,
        )
        .bind(new Date().toISOString(), fact.id)
        .run();
      throw err;
    }

    // Entry is created; finalize brain_facts even if secondary state metadata fails.
    if (entryState === "pending" || externalId || accountRef) {
      await setEntryState(linkToken, {
        entryId: createdEntryId,
        state: entryState,
        accountRef,
        externalId,
        auditSource: "import",
      });
    }

    if (entryState === "posted" && fact.matched_entry_id) {
      const matchedState = await db
        .prepare(`SELECT state FROM entry_states WHERE entry_id = ? LIMIT 1`)
        .bind(fact.matched_entry_id)
        .first<{ state: string }>();
      if (matchedState?.state === "pending") {
        await matchPendingToPosted(linkToken, {
          pendingEntryId: fact.matched_entry_id,
          postedEntryId: createdEntryId,
          auditSource: "import",
        });
      }
    }

    await db.batch([
      db
        .prepare(
          `UPDATE brain_facts
           SET status = 'booked', booked_entry_id = ?, updated_at = ?
           WHERE id = ? AND status = 'booking'`,
        )
        .bind(createdEntryId, new Date().toISOString(), fact.id),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "confirm",
        entity: "brain_fact",
        entityId: fact.id,
        after: { booked_entry_id: createdEntryId },
      }),
    ]);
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
    const auditStmts: D1PreparedStatement[] = dismissedIds.map((id) =>
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "reject",
        entity: "brain_fact",
        entityId: id,
        after: { status: "dismissed" },
      }),
    );
    await db.batch(auditStmts);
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
