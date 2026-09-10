import crypto from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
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

    const { error } = await supabaseAdmin.from("brain_facts").insert({
      brain_id: ctx.brain.id,
      source_id: sourceId,
      kind: "upload",
      status: "pending",
      direction: fact.direction,
      amount: amountMinor,
      entry_date: fact.entry_date,
      merchant,
      note: fact.note ?? null,
      target_pot_id: ctx.scope.id,
      dedup_key: dedupKey,
      raw: {
        occurrence,
        account_hint: fact.account_hint ?? null,
        currency: currency ?? null,
        currency_mismatch: mismatch,
        amount_major: fact.amount_major,
      },
    });

    if (error?.code === "23505") {
      occurrence += 1;
      continue;
    }
    if (error) throw new Error("Couldn't save extracted rows.");
    inserted += 1;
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
  const dedupKey = chatDedupKey({
    entryDate: input.entryDate,
    amountMinor: input.amountMinor,
    direction: input.direction,
    person: input.personId ?? input.personName ?? "",
    note: normalizeMerchant(input.note ?? input.merchant ?? ""),
  });

  const { data, error } = await supabaseAdmin
    .from("brain_facts")
    .insert({
      brain_id: ctx.brain.id,
      source_id: null,
      kind: "chat",
      status: "pending",
      direction: input.direction,
      amount: input.amountMinor,
      entry_date: input.entryDate,
      merchant: input.merchant ?? null,
      note: input.note,
      person_id: input.personId,
      target_pot_id: input.targetPotId,
      dedup_key: dedupKey,
      raw: { person_name: input.personName },
    })
    .select("id, person_id, target_pot_id, amount, entry_date, direction, note, merchant")
    .single();

  if (error?.code === "23505") {
    const { data: existing, error: readError } = await supabaseAdmin
      .from("brain_facts")
      .select("id, person_id, target_pot_id, amount, entry_date, direction, note, merchant")
      .eq("brain_id", ctx.brain.id)
      .eq("dedup_key", dedupKey)
      .maybeSingle();
    if (readError || !existing) throw new Error("Couldn't stage that entry.");
    return existing;
  }
  if (error || !data) throw new Error("Couldn't stage that entry.");
  return data;
}
