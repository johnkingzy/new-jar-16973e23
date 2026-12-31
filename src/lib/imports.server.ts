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
import {
  assignLoadedFactOccurrences,
  decideIncomingImport,
  dedupLookupKeys,
  findCompatibleFact,
  indexedFactTaken,
  normalizeMerchant,
  postedFollowupKey,
  preferPostedMatch,
  registrationLookupKeys,
  rememberIndexedFact,
  storedTransactionKey,
  takeOccurrence,
  type ExistingFactMatch,
  type FactIndex,
} from "./import-dedup";
import { findMatchingPendingEntry } from "./jar-planning";
import { getJarSettings } from "./jar-settings.server";
import { loadSubtree, resolveLink } from "./pot-scope.server";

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

export function buildCrossUploadDedupKey(row: {
  external_id?: string | null | undefined;
  account_ref?: string | null | undefined;
  date: string;
  amount_cents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
  sameRowIndex?: number | undefined;
}): string {
  if (row.external_id?.trim()) {
    return `ext:${row.external_id.trim()}`;
  }
  return storedTransactionKey({
    date: row.date,
    amountCents: row.amount_cents,
    direction: row.direction,
    merchant: row.merchant,
    note: row.note,
    accountRef: row.account_ref,
    sameRowIndex: row.sameRowIndex,
  });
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
  const brainsRes = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id IN (${placeholders(treeIds.length)})`)
    .bind(...treeIds)
    .all<{ id: string }>();
  const brainIds = [...new Set([brainId, ...(brainsRes.results ?? []).map((b) => b.id)])];

  const ph = placeholders(treeIds.length);
  const brainPh = placeholders(brainIds.length);
  const [rulesRes, existingFactsRes, existingEntriesRes, existingStatesRes] = await Promise.all([
    db
      .prepare(`SELECT merchant_pattern, target_pot_id FROM merchant_pot_rules WHERE root_pot_id = ?`)
      .bind(auth.rootPotId)
      .all<{ merchant_pattern: string; target_pot_id: string }>(),
    db
      .prepare(
        `SELECT id, brain_id, dedup_key, external_id, account_ref, amount, entry_date, direction, merchant, note, status, entry_state, booked_entry_id
         FROM brain_facts
         WHERE brain_id IN (${brainPh})`,
      )
      .bind(...brainIds)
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
  const existingFactById = new Map<string, ExistingFactMatch>();
  const existingByDedup: FactIndex = new Map();
  const existingByExternal = new Map<string, string>();
  const rememberFact = (meta: ExistingFactMatch, extraKeys: string[] = []) => {
    existingFactById.set(meta.id, meta);
    rememberIndexedFact(existingByDedup, meta, extraKeys);
  };
  const loadedOccurrences = assignLoadedFactOccurrences(
    existingFacts.map((f) => ({
      id: String(f["id"]),
      dedupKey: String(f["dedup_key"]),
      entryState: f["entry_state"] === "pending" ? "pending" : "posted",
      accountRef: (f["account_ref"] as string | null) ?? null,
      date: String(f["entry_date"]),
      amountCents: Number(f["amount"]),
      direction: f["direction"] as EntryDirection,
      merchant: (f["merchant"] as string | null) ?? null,
      note: (f["note"] as string | null) ?? null,
    })),
  );
  for (const f of existingFacts) {
    const identity = {
      accountRef: (f["account_ref"] as string | null) ?? null,
      date: String(f["entry_date"]),
      amountCents: Number(f["amount"]),
      direction: f["direction"] as EntryDirection,
      merchant: (f["merchant"] as string | null) ?? null,
      note: (f["note"] as string | null) ?? null,
      sameRowIndex: loadedOccurrences.get(String(f["id"])) ?? 0,
    };
    const meta: ExistingFactMatch = {
      id: String(f["id"]),
      status: String(f["status"]),
      entryState: f["entry_state"] === "pending" ? "pending" : "posted",
      bookedEntryId: (f["booked_entry_id"] as string | null) ?? null,
      dedupKey: String(f["dedup_key"]),
      brainId: String(f["brain_id"]),
      accountRef: identity.accountRef,
    };
    rememberFact(meta, registrationLookupKeys(meta.dedupKey, identity));
    if (f["external_id"]) {
      const extKey = String(f["external_id"]);
      const prevId = existingByExternal.get(extKey);
      const prev = prevId ? existingFactById.get(prevId) : undefined;
      if (!prev || (prev.entryState === "pending" && meta.entryState === "posted")) {
        existingByExternal.set(extKey, meta.id);
      }
    }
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
    accountRef: string | null;
  }> = [];

  const toUpgrade: Array<{
    factId: string;
    row: ImportRowInput;
    extId: string | null;
  }> = [];

  let duplicates = 0;
  let matchedExisting = 0;
  const seenCountInBatch = new Map<string, number>();

  for (const row of input.rows) {
    const extId = row.external_id?.trim() || null;
    const sameRowIndex = takeOccurrence(seenCountInBatch, {
      accountRef: row.account_ref,
      date: row.date,
      amountCents: row.amount_cents,
      direction: row.direction,
      merchant: row.merchant,
      note: row.note,
    });
    const identity = {
      accountRef: row.account_ref,
      date: row.date,
      amountCents: row.amount_cents,
      direction: row.direction,
      merchant: row.merchant,
      note: row.note,
      sameRowIndex,
    };
    const baseDedup = buildCrossUploadDedupKey({ ...row, sameRowIndex });
    const lookupKeys = [baseDedup, ...dedupLookupKeys(identity)];
    const extFactId = extId ? existingByExternal.get(extId) : undefined;
    const dupMeta = preferPostedMatch(
      extFactId ? (existingFactById.get(extFactId) ?? null) : null,
      findCompatibleFact(existingByDedup, lookupKeys, row.account_ref ?? null),
    );

    let dedupKeyToUse = baseDedup;
    let forcedMatchedEntryId: string | null = null;
    const decision = decideIncomingImport({
      incomingPending: Boolean(row.pending),
      baseKey: baseDedup,
      existing: dupMeta,
      postedKeyTaken: indexedFactTaken(existingByDedup, postedFollowupKey(baseDedup)),
      targetBrainId: brainId,
    });

    if (decision.action === "duplicate") {
      if (dupMeta && row.account_ref && !dupMeta.accountRef) {
        const staged = toStage.find((item) => item.factId === dupMeta.id);
        if (staged) {
          staged.accountRef = row.account_ref;
        } else {
          await db
            .prepare(`UPDATE brain_facts SET account_ref = ? WHERE id = ? AND account_ref IS NULL`)
            .bind(row.account_ref, dupMeta.id)
            .run();
        }
        dupMeta.accountRef = row.account_ref;
      }
      duplicates += 1;
      continue;
    }
    if (decision.action === "upgrade") {
      toUpgrade.push({ factId: decision.factId, row, extId });
      if (dupMeta) dupMeta.entryState = "posted";
      continue;
    }
    dedupKeyToUse = decision.dedupKey;
    if (
      dupMeta?.status === "booked" &&
      dupMeta.bookedEntryId &&
      stateByEntryId.get(dupMeta.bookedEntryId)?.state === "pending"
    ) {
      forcedMatchedEntryId = dupMeta.bookedEntryId;
    }

    let matchedEntryId: string | null =
      forcedMatchedEntryId ?? (extId ? entryByExternal.get(extId) : undefined) ?? null;
    let matchedPendingPotId: string | null = null;
    if (matchedEntryId) {
      const existingPending = pendingEntries.find((p) => p.entryId === matchedEntryId);
      if (existingPending) matchedPendingPotId = existingPending.potId;
    }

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
    const entryState: "pending" | "posted" = row.pending ? "pending" : "posted";
    rememberFact(
      {
        id: factId,
        status: "pending",
        entryState,
        bookedEntryId: null,
        dedupKey: dedupKeyToUse,
        brainId,
        accountRef: row.account_ref ?? null,
      },
      dedupLookupKeys(identity),
    );
    if (extId) existingByExternal.set(extId, factId);

    toStage.push({
      factId,
      row,
      dedupKey: dedupKeyToUse,
      extId,
      matchedEntryId,
      targetPotId,
      entryState,
      accountRef: row.account_ref ?? null,
    });
  }

  if (toStage.length === 0 && toUpgrade.length === 0) {
    return {
      sourceId: null,
      staged: 0,
      duplicates,
      matchedExisting,
      factIds: [],
    };
  }

  if (toUpgrade.length > 0) {
    const nowIso = new Date().toISOString();
    await db.batch(
      toUpgrade.map((item) =>
        db
          .prepare(
            `UPDATE brain_facts
             SET entry_state = 'posted',
                 entry_date = ?,
                 amount = ?,
                 merchant = COALESCE(?, merchant),
                 note = COALESCE(?, note),
                 account_ref = COALESCE(?, account_ref),
                 external_id = COALESCE(external_id, ?),
                 raw = ?,
                 updated_at = ?
             WHERE id = ? AND status = 'pending'`,
          )
          .bind(
            item.row.date,
            item.row.amount_cents,
            item.row.merchant ?? null,
            item.row.note ?? item.row.merchant ?? null,
            item.row.account_ref ?? null,
            item.extId,
            JSON.stringify(item.row),
            nowIso,
            item.factId,
          ),
      ),
    );
  }

  if (toStage.length === 0) {
    const upgradedIds = toUpgrade.map((u) => u.factId);
    return {
      sourceId: null,
      staged: upgradedIds.length,
      duplicates,
      matchedExisting,
      factIds: upgradedIds,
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
          item.accountRef,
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

  const allStagedIds = [...toUpgrade.map((u) => u.factId), ...stagedFactIds];

  return {
    sourceId,
    staged: allStagedIds.length,
    duplicates,
    matchedExisting,
    factIds: allStagedIds,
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

export function reviewFactPersonId(
  fact: { id: string; person_id: string | null },
  input: {
    personId?: string | null | undefined;
    personByFactId?: Record<string, string | null> | undefined;
  },
): string | null {
  return input.personByFactId?.[fact.id] ?? input.personId ?? fact.person_id ?? null;
}

export function assertReviewConfirmReady(input: {
  facts: Array<{ id: string; person_id: string | null; target_pot_id: string }>;
  personId?: string | null | undefined;
  personByFactId?: Record<string, string | null> | undefined;
  targetPotId?: string | undefined;
  personRequired: boolean;
  treePotIds: Iterable<string>;
  validPersonIds: Iterable<string>;
}): void {
  const treePotIds = new Set(input.treePotIds);
  const validPersonIds = new Set(input.validPersonIds);
  for (const fact of input.facts) {
    const personId = reviewFactPersonId(fact, input);
    if (input.personRequired && !personId) {
      throw new Error("Pick a person before confirming");
    }
    if (personId && !validPersonIds.has(personId)) {
      throw new Error("That person isn't in this jar");
    }
    const targetPotId = input.targetPotId ?? fact.target_pot_id;
    if (!treePotIds.has(targetPotId)) {
      throw new Error("Target pot is not part of this jar");
    }
  }
}

export async function confirmReviewFacts(
  linkToken: string,
  input: {
    factIds: string[];
    personId?: string | null | undefined;
    personByFactId?: Record<string, string | null> | undefined;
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

  const neededPersonIds = [
    ...new Set(
      facts
        .map(({ fact }) => reviewFactPersonId(fact, input))
        .filter((personId): personId is string => Boolean(personId)),
    ),
  ];
  const validPersonIds = new Set<string>();
  if (neededPersonIds.length > 0) {
    const peopleRes = await db
      .prepare(
        `SELECT id FROM people
         WHERE id IN (${placeholders(neededPersonIds.length)})
           AND pot_id IN (${placeholders(treeIds.length)})
           AND deleted_at IS NULL`,
      )
      .bind(...neededPersonIds, ...treeIds)
      .all<{ id: string }>();
    for (const row of peopleRes.results ?? []) validPersonIds.add(row.id);
  }
  assertReviewConfirmReady({
    facts: facts.map(({ fact }) => fact),
    personId: input.personId,
    personByFactId: input.personByFactId,
    targetPotId: input.targetPotId,
    personRequired: settings.person_required,
    treePotIds: treeIds,
    validPersonIds,
  });

  for (const { fact, entryState, externalId, accountRef } of facts) {
    const personId = reviewFactPersonId(fact, input);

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

    const targetPotId = input.targetPotId ?? fact.target_pot_id;
    if (!treeIds.includes(targetPotId)) {
      await db
        .prepare(
          `UPDATE brain_facts SET status = 'pending', updated_at = ?
           WHERE id = ? AND status = 'booking'`,
        )
        .bind(new Date().toISOString(), fact.id)
        .run();
      throw new Error("Target pot is not part of this jar");
    }

    if (personId) {
      const personRow = await db
        .prepare(
          `SELECT id FROM people
           WHERE id = ? AND pot_id IN (${placeholders(treeIds.length)}) AND deleted_at IS NULL
           LIMIT 1`,
        )
        .bind(personId, ...treeIds)
        .first<{ id: string }>();
      if (!personRow) {
        await db
          .prepare(
            `UPDATE brain_facts SET status = 'pending', updated_at = ?
             WHERE id = ? AND status = 'booking'`,
          )
          .bind(new Date().toISOString(), fact.id)
          .run();
        throw new Error("That person isn't in this jar");
      }
    }

    let pendingToMatchId: string | null = null;
    if (entryState === "posted" && fact.matched_entry_id) {
      const matchedState = await db
        .prepare(`SELECT state FROM entry_states WHERE entry_id = ? LIMIT 1`)
        .bind(fact.matched_entry_id)
        .first<{ state: string }>();
      if (matchedState?.state === "pending") {
        pendingToMatchId = fact.matched_entry_id;
      }
    }

    const createdEntryId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const noteText = fact.note ?? fact.merchant ?? null;

    const batchStmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO entries (id, pot_id, direction, amount, person_id, entry_date, note)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          createdEntryId,
          targetPotId,
          fact.direction,
          fact.amount,
          personId,
          fact.entry_date,
          noteText,
        ),
    ];

    if (entryState === "pending" || externalId || accountRef) {
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO entry_states (entry_id, state, account_ref, external_id, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(entry_id) DO UPDATE SET
               state = excluded.state,
               account_ref = excluded.account_ref,
               external_id = excluded.external_id,
               updated_at = excluded.updated_at`,
          )
          .bind(createdEntryId, entryState, accountRef, externalId, nowIso),
      );
    }

    if (pendingToMatchId) {
      batchStmts.push(
        db
          .prepare(
            `UPDATE entry_states
             SET state = 'matched', posted_entry_id = ?, matched_at = ?, updated_at = ?
             WHERE entry_id = ? AND state = 'pending'`,
          )
          .bind(createdEntryId, nowIso, nowIso, pendingToMatchId),
      );
    }

    batchStmts.push(
      db
        .prepare(
          `UPDATE brain_facts
           SET status = 'booked', booked_entry_id = ?, updated_at = ?
           WHERE id = ? AND status = 'booking'`,
        )
        .bind(createdEntryId, nowIso, fact.id),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: "import",
        action: "create",
        entity: "entry",
        entityId: createdEntryId,
        after: {
          pot_id: targetPotId,
          direction: fact.direction,
          amount: fact.amount,
          person_id: personId,
          entry_date: fact.entry_date,
          note: noteText,
          entry_state: entryState,
        },
      }),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "confirm",
        entity: "brain_fact",
        entityId: fact.id,
        after: { booked_entry_id: createdEntryId },
      }),
    );

    try {
      await db.batch(batchStmts);
    } catch (err) {
      await db
        .prepare(
          `UPDATE brain_facts SET status = 'pending', updated_at = ?
           WHERE id = ? AND status = 'booking'`,
        )
        .bind(new Date().toISOString(), fact.id)
        .run();
      throw err;
    }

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

  const pendingRes = await db
    .prepare(
      `SELECT id FROM brain_facts
       WHERE brain_id IN (${placeholders(brainIds.length)})
         AND id IN (${placeholders(factIds.length)})
         AND status = 'pending'`,
    )
    .bind(...brainIds, ...factIds)
    .all<{ id: string }>();

  const targetIds = (pendingRes.results ?? []).map((r) => r.id);
  if (targetIds.length === 0) return { dismissed: 0 };

  const audit = await resolveAuditActor(resolved.link.id);
  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE brain_facts
         SET status = 'dismissed', updated_at = ?
         WHERE id IN (${placeholders(targetIds.length)}) AND status = 'pending'`,
      )
      .bind(nowIso, ...targetIds),
    ...targetIds.map((id) =>
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "reject",
        entity: "brain_fact",
        entityId: id,
        after: { status: "dismissed" },
      }),
    ),
  ];
  await db.batch(stmts);
  return { dismissed: targetIds.length };
}

export interface MerchantPotRuleView {
  id: string;
  merchantPattern: string;
  targetPotId: string;
  targetPotName: string;
}

export async function listMerchantPotRules(linkToken: string): Promise<MerchantPotRuleView[]> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can view merchant rules");

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const potNameById = new Map(tree.map((p) => [p.id, p.name]));

  const res = await db
    .prepare(
      `SELECT id, merchant_pattern, target_pot_id
       FROM merchant_pot_rules
       WHERE root_pot_id = ?
       ORDER BY merchant_pattern ASC`,
    )
    .bind(resolved.pot.id)
    .all<{ id: string; merchant_pattern: string; target_pot_id: string }>();

  return (res.results ?? []).map((r) => ({
    id: r.id,
    merchantPattern: r.merchant_pattern,
    targetPotId: r.target_pot_id,
    targetPotName: potNameById.get(r.target_pot_id) ?? "Jar",
  }));
}

export async function deleteMerchantPotRule(
  linkToken: string,
  ruleId: string,
): Promise<{ ok: true }> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can manage merchant rules");

  const db = await getDb();
  const existing = await db
    .prepare(
      `SELECT id, merchant_pattern, target_pot_id
       FROM merchant_pot_rules
       WHERE id = ? AND root_pot_id = ?
       LIMIT 1`,
    )
    .bind(ruleId, resolved.pot.id)
    .first<{ id: string; merchant_pattern: string; target_pot_id: string }>();
  if (!existing) throw new Error("Merchant rule not found");

  const audit = await resolveAuditActor(resolved.link.id);
  await db.batch([
    db
      .prepare(`DELETE FROM merchant_pot_rules WHERE id = ? AND root_pot_id = ?`)
      .bind(ruleId, resolved.pot.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "delete",
      entity: "merchant_pot_rule",
      entityId: existing.merchant_pattern,
      before: {
        merchant_pattern: existing.merchant_pattern,
        target_pot_id: existing.target_pot_id,
      },
    }),
  ]);
  return { ok: true };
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
