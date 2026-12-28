import crypto from "node:crypto";
import { getDb } from "@/lib/cf-env.server";
import { isUniqueViolation } from "@/db/mappers";
import { toMinorUnits } from "@/lib/jar-totals";
import type { BrainContext } from "./access.server";
import type { ExtractedFact } from "./extract-schema";

export function normalizeMerchant(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "");
}

export function uploadDedupKey(input: {
  sourceId: string;
  occurrence: number;
  entryDate: string;
  amountMinor: number;
  direction: "in" | "out";
  merchant: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      [
        input.sourceId,
        String(input.occurrence),
        input.entryDate,
        String(input.amountMinor),
        input.direction,
        normalizeMerchant(input.merchant),
      ].join("|"),
    )
    .digest("hex");
}

export async function insertExtractedFacts(
  ctx: BrainContext,
  sourceId: string,
  facts: ExtractedFact[],
  startOccurrence: number,
  jarCurrency: string,
): Promise<{ inserted: number; nextOccurrence: number }> {
  const db = await getDb();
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
    const dedupKey = uploadDedupKey({
      sourceId,
      occurrence,
      entryDate: fact.entry_date,
      amountMinor,
      direction: fact.direction,
      merchant: merchant ?? "",
    });

    const rawJson = JSON.stringify({
      occurrence,
      account_hint: fact.account_hint ?? null,
      currency: currency ?? null,
      currency_mismatch: mismatch,
      amount_major: fact.amount_major,
    });

    try {
      await db
        .prepare(
          `INSERT INTO brain_facts
           (id, brain_id, source_id, kind, status, direction, amount, entry_date, merchant, note, target_pot_id, dedup_key, raw)
           VALUES (?, ?, ?, 'upload', 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          ctx.brain.id,
          sourceId,
          fact.direction,
          amountMinor,
          fact.entry_date,
          merchant,
          fact.note ?? null,
          ctx.scope.id,
          dedupKey,
          rawJson,
        )
        .run();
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
