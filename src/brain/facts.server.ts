import crypto from "node:crypto";
import { getDb } from "@/lib/cf-env.server";
import {
  isUniqueViolation,
  mapEntry,
  mapEntryState,
  placeholders,
  type RawRow,
} from "@/db/mappers";
import { findMatchingPendingEntry } from "@/lib/jar-planning";
import {
  assignLoadedFactOccurrences,
  decideIncomingImport,
  dedupLookupKeys,
  findCompatibleFact,
  indexedFactTaken,
  normalizeMerchant,
  postedFollowupKey,
  registrationLookupKeys,
  rememberIndexedFact,
  transactionFingerprint,
  type ExistingFactMatch,
  type FactIndex,
} from "@/lib/import-dedup";
import { toMinorUnits } from "@/lib/jar-totals";
import type { BrainContext } from "./access.server";
import type { ExtractedFact } from "./extract-schema";

export { normalizeMerchant };

export function uploadDedupKey(input: {
  sourceId?: string | undefined;
  occurrence?: number | undefined;
  entryDate: string;
  amountMinor: number;
  direction: "in" | "out";
  merchant: string;
  sameRowIndex?: number | undefined;
}): string {
  return transactionFingerprint({
    date: input.entryDate,
    amountCents: input.amountMinor,
    direction: input.direction,
    merchant: input.merchant,
    sameRowIndex: input.sameRowIndex ?? input.occurrence,
  });
}

function suggestPotFromRules(
  merchantOrNote: string | null | undefined,
  rules: Array<{ merchant_pattern: string; target_pot_id: string }>,
): string | null {
  const norm = normalizeMerchant(merchantOrNote);
  if (!norm) return null;
  let best: { potId: string; len: number } | null = null;
  for (const r of rules) {
    const pat = normalizeMerchant(r.merchant_pattern);
    if (!pat) continue;
    if (norm.includes(pat) && (!best || pat.length > best.len)) {
      best = { potId: r.target_pot_id, len: pat.length };
    }
  }
  return best?.potId ?? null;
}

export async function insertExtractedFacts(
  ctx: BrainContext,
  sourceId: string,
  facts: ExtractedFact[],
  startOccurrence: number,
  jarCurrency: string,
): Promise<{ inserted: number; nextOccurrence: number }> {
  const db = await getDb();
  const subtreeIds = [...ctx.subtreeIds];
  const ph = placeholders(subtreeIds.length);
  const rootBrain = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id = ? LIMIT 1`)
    .bind(ctx.resolved.pot.id)
    .first<{ id: string }>();
  const brainIds = [
    ...new Set(
      [ctx.brain.id, ...ctx.subtreeBrainIds, rootBrain?.id].filter((id): id is string =>
        Boolean(id),
      ),
    ),
  ];
  const brainPh = placeholders(brainIds.length);

  const [rulesRes, entriesRes, statesRes, existingFactsRes] = await Promise.all([
    db
      .prepare(
        `SELECT merchant_pattern, target_pot_id FROM merchant_pot_rules WHERE root_pot_id = ?`,
      )
      .bind(ctx.resolved.pot.id)
      .all<{ merchant_pattern: string; target_pot_id: string }>(),
    subtreeIds.length > 0
      ? db
          .prepare(
            `SELECT * FROM entries
             WHERE pot_id IN (${ph}) AND deleted_at IS NULL AND transfer_pot_id IS NULL`,
          )
          .bind(...subtreeIds)
          .all<RawRow>()
      : Promise.resolve({ results: [] as RawRow[] }),
    subtreeIds.length > 0
      ? db
          .prepare(
            `SELECT es.* FROM entry_states es
             JOIN entries e ON e.id = es.entry_id
             WHERE e.pot_id IN (${ph}) AND e.deleted_at IS NULL`,
          )
          .bind(...subtreeIds)
          .all<RawRow>()
      : Promise.resolve({ results: [] as RawRow[] }),
    db
      .prepare(
        `SELECT id, brain_id, dedup_key, account_ref, amount, entry_date, direction, merchant, note, status, entry_state, booked_entry_id
         FROM brain_facts
         WHERE brain_id IN (${brainPh})`,
      )
      .bind(...brainIds)
      .all<RawRow>(),
  ]);

  const merchantRules = (rulesRes.results ?? []).filter((r) => ctx.subtreeIds.has(r.target_pot_id));
  const entries = (entriesRes.results ?? []).map(mapEntry);
  const stateByEntryId = new Map(
    (statesRes.results ?? []).map((r) => {
      const st = mapEntryState(r);
      return [st.entry_id, st] as const;
    }),
  );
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

  const existingByDedup: FactIndex = new Map();
  const rememberFact = (meta: ExistingFactMatch, extraKeys: string[] = []) => {
    rememberIndexedFact(existingByDedup, meta, extraKeys);
  };
  const existingFacts = existingFactsRes.results ?? [];
  const loadedOccurrences = assignLoadedFactOccurrences(
    existingFacts.map((f) => ({
      id: String(f["id"]),
      dedupKey: String(f["dedup_key"]),
      entryState: f["entry_state"] === "pending" ? "pending" : "posted",
      accountRef: (f["account_ref"] as string | null) ?? null,
      date: String(f["entry_date"]),
      amountCents: Number(f["amount"]),
      direction: f["direction"] as "in" | "out",
      merchant: (f["merchant"] as string | null) ?? null,
      note: (f["note"] as string | null) ?? null,
    })),
  );
  for (const f of existingFacts) {
    const identity = {
      accountRef: (f["account_ref"] as string | null) ?? null,
      date: String(f["entry_date"]),
      amountCents: Number(f["amount"]),
      direction: f["direction"] as "in" | "out",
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
  }

  const seenCountInUpload = new Map<string, number>();

  let occurrence = startOccurrence;
  let inserted = 0;

  for (const fact of facts) {
    const amountMinor = toMinorUnits(fact.amount_major);
    if (amountMinor <= 0) {
      occurrence += 1;
      continue;
    }

    const currency = fact.currency?.toUpperCase();
    const mismatch = Boolean(currency && currency !== jarCurrency.toUpperCase());
    const merchant = fact.merchant?.trim() || null;
    const baseSig = [
      fact.entry_date,
      String(amountMinor),
      fact.direction,
      normalizeMerchant(merchant ?? fact.note ?? ""),
    ].join("|");
    const sameRowIndex = seenCountInUpload.get(baseSig) ?? 0;
    seenCountInUpload.set(baseSig, sameRowIndex + 1);

    const baseKey = uploadDedupKey({
      entryDate: fact.entry_date,
      amountMinor,
      direction: fact.direction,
      merchant: merchant ?? fact.note ?? "",
      sameRowIndex,
    });
    const lookupKeys = [
      baseKey,
      ...dedupLookupKeys({
        date: fact.entry_date,
        amountCents: amountMinor,
        direction: fact.direction,
        merchant,
        note: fact.note ?? null,
        sameRowIndex,
      }),
    ];
    const dupMeta = findCompatibleFact(existingByDedup, lookupKeys, null);
    const decision = decideIncomingImport({
      incomingPending: false,
      baseKey,
      existing: dupMeta,
      postedKeyTaken: indexedFactTaken(existingByDedup, postedFollowupKey(baseKey)),
      targetBrainId: ctx.brain.id,
    });

    if (decision.action === "duplicate") {
      occurrence += 1;
      continue;
    }

    if (decision.action === "upgrade") {
      await db
        .prepare(
          `UPDATE brain_facts
           SET entry_state = 'posted',
               entry_date = ?,
               amount = ?,
               merchant = COALESCE(?, merchant),
               note = COALESCE(?, note),
               updated_at = ?
           WHERE id = ? AND status = 'pending'`,
        )
        .bind(
          fact.entry_date,
          amountMinor,
          merchant,
          fact.note ?? merchant,
          new Date().toISOString(),
          decision.factId,
        )
        .run();
      if (dupMeta) dupMeta.entryState = "posted";
      inserted += 1;
      occurrence += 1;
      continue;
    }

    let matchedEntryId: string | null = null;
    let matchedPendingPotId: string | null = null;
    const sameDirPending = pendingEntries.filter((p) => p.direction === fact.direction);
    const pendingHit = findMatchingPendingEntry(
      {
        amountCents: amountMinor,
        entryDate: fact.entry_date,
        accountRef: fact.account_hint ?? null,
        note: merchant ?? fact.note ?? null,
      },
      sameDirPending,
    );
    if (pendingHit) {
      matchedEntryId = pendingHit.entryId;
      matchedPendingPotId =
        sameDirPending.find((p) => p.entryId === pendingHit.entryId)?.potId ?? null;
    } else {
      const exactHit = entries.find(
        (e) =>
          e.direction === fact.direction &&
          e.amount === amountMinor &&
          e.entry_date === fact.entry_date &&
          (stateByEntryId.get(e.id)?.state ?? "posted") === "posted",
      );
      if (exactHit) matchedEntryId = exactHit.id;
    }

    const targetPotId =
      matchedPendingPotId ??
      suggestPotFromRules(merchant ?? fact.note, merchantRules) ??
      ctx.scope.id;

    const rawJson = JSON.stringify({
      occurrence,
      account_hint: fact.account_hint ?? null,
      currency: currency ?? null,
      currency_mismatch: mismatch,
      amount_major: fact.amount_major,
    });

    const factId = crypto.randomUUID();
    try {
      await db
        .prepare(
          `INSERT INTO brain_facts
           (id, brain_id, source_id, kind, status, direction, amount, entry_date, merchant, note, target_pot_id, dedup_key, matched_entry_id, raw)
           VALUES (?, ?, ?, 'upload', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          factId,
          ctx.brain.id,
          sourceId,
          fact.direction,
          amountMinor,
          fact.entry_date,
          merchant,
          fact.note ?? null,
          targetPotId,
          decision.dedupKey,
          matchedEntryId,
          rawJson,
        )
        .run();
      rememberFact(
        {
          id: factId,
          status: "pending",
          entryState: "posted",
          bookedEntryId: null,
          dedupKey: decision.dedupKey,
          brainId: ctx.brain.id,
          accountRef: null,
        },
        dedupLookupKeys({
          date: fact.entry_date,
          amountCents: amountMinor,
          direction: fact.direction,
          merchant,
          note: fact.note ?? null,
          sameRowIndex,
        }),
      );
      inserted += 1;
    } catch (err) {
      if (!isUniqueViolation(err)) {
        throw new Error("Couldn't save extracted rows.");
      }
    }
    occurrence += 1;
  }

  return { inserted, nextOccurrence: occurrence };
}

export function chatDedupKey(input: {
  entryDate: string;
  amountMinor: number;
  direction: "in" | "out";
  person: string;
  note: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      [
        "chat",
        input.entryDate,
        String(input.amountMinor),
        input.direction,
        input.person,
        input.note,
      ].join("|"),
    )
    .digest("hex");
}

export async function insertChatFact(
  ctx: BrainContext,
  input: {
    direction: "in" | "out";
    amountMinor: number;
    entryDate: string;
    personId: string | null;
    personName: string | null;
    note: string | null;
    targetPotId: string;
    merchant?: string | null;
  },
): Promise<{
  id: string;
  person_id: string | null;
  target_pot_id: string;
  amount: number;
  entry_date: string;
  direction: "in" | "out";
  note: string | null;
  merchant: string | null;
}> {
  const db = await getDb();
  const dedupKey = chatDedupKey({
    entryDate: input.entryDate,
    amountMinor: input.amountMinor,
    direction: input.direction,
    person: input.personId ?? input.personName ?? "",
    note: normalizeMerchant(input.note ?? input.merchant ?? ""),
  });

  type ReturnedFact = {
    id: string;
    person_id: string | null;
    target_pot_id: string;
    amount: number;
    entry_date: string;
    direction: "in" | "out";
    note: string | null;
    merchant: string | null;
  };

  try {
    const row = await db
      .prepare(
        `INSERT INTO brain_facts
         (id, brain_id, source_id, kind, status, direction, amount, entry_date, merchant, note, person_id, target_pot_id, dedup_key, raw)
         VALUES (?, ?, NULL, 'chat', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id, person_id, target_pot_id, amount, entry_date, direction, note, merchant`,
      )
      .bind(
        crypto.randomUUID(),
        ctx.brain.id,
        input.direction,
        input.amountMinor,
        input.entryDate,
        input.merchant ?? null,
        input.note,
        input.personId,
        input.targetPotId,
        dedupKey,
        JSON.stringify({ person_name: input.personName }),
      )
      .first<ReturnedFact>();
    if (!row) throw new Error("Couldn't stage that entry.");
    return row;
  } catch (err) {
    if (!isUniqueViolation(err)) throw new Error("Couldn't stage that entry.");
    const existing = await db
      .prepare(
        `SELECT id, person_id, target_pot_id, amount, entry_date, direction, note, merchant
         FROM brain_facts
         WHERE brain_id = ? AND dedup_key = ?
         LIMIT 1`,
      )
      .bind(ctx.brain.id, dedupKey)
      .first<ReturnedFact>();
    if (!existing) throw new Error("Couldn't stage that entry.");
    return existing;
  }
}
