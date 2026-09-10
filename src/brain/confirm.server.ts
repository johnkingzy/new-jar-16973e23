import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { allocateToSubJar, createEntry } from "@/lib/pots.server";
import { toMinorUnits } from "@/lib/jar-totals";
import type { BrainContext } from "./access.server";
import { logBrainEvent } from "./usage.server";

const STALE_BOOKING_MS = 5 * 60 * 1000;

type FactRow = {
  id: string;
  person_id: string | null;
  target_pot_id: string;
  direction: "in" | "out";
  amount: number;
  entry_date: string;
  note: string | null;
  merchant: string | null;
  matched_entry_id: string | null;
  raw: Json;
};

async function reapStaleBookings(brainId: string): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_BOOKING_MS).toISOString();
  await supabaseAdmin
    .from("brain_facts")
    .update({ status: "pending", updated_at: new Date().toISOString() })
    .eq("brain_id", brainId)
    .eq("status", "booking")
    .lt("updated_at", cutoff);
}

function canWriteEntries(ctx: BrainContext): boolean {
  const role = ctx.resolved.link.role;
  return role === "owner" || role === "editor" || role === "scoped_editor";
}

function mergeRaw(raw: Json, extra: Record<string, unknown>): Json {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return { ...base, ...extra } as Json;
}

export async function confirmFacts(
  ctx: BrainContext,
  input: {
    factIds: string[];
    overlays?:
      | Record<string, { personId?: string | undefined; targetPotId?: string | undefined }>
      | undefined;
    treatMatchedAsSame?: string[] | undefined;
  },
): Promise<{ booked: number }> {
  if (!canWriteEntries(ctx)) throw new Error("Not allowed to add entries");
  await reapStaleBookings(ctx.brain.id);

  const { data: facts, error } = await supabaseAdmin
    .from("brain_facts")
    .select(
      "id, person_id, target_pot_id, direction, amount, entry_date, note, merchant, matched_entry_id, raw",
    )
    .eq("brain_id", ctx.brain.id)
    .in("id", input.factIds)
    .eq("status", "pending");

  if (error) throw new Error("Couldn't load those rows.");
  if (!facts || facts.length !== input.factIds.length) {
    throw new Error("Some of those rows are no longer pending.");
  }

  const treat = new Set(input.treatMatchedAsSame ?? []);
  const overlays = input.overlays ?? {};

  for (const fact of facts) {
    const overlay = overlays[fact.id];
    const personId = overlay?.personId ?? fact.person_id;
    const targetPotId = overlay?.targetPotId ?? fact.target_pot_id;
    if (!personId) throw new Error("Pick a person before confirming.");
    if (!ctx.subtreeIds.has(targetPotId)) throw new Error("That jar isn't in scope.");
    if (
      ctx.resolved.link.role === "scoped_editor" &&
      !ctx.resolved.link.allowed_person_ids.includes(personId)
    ) {
      throw new Error("Not allowed to add entries for this person");
    }
  }

  let booked = 0;
  for (const fact of facts as FactRow[]) {
    const overlay = overlays[fact.id];
    const personId = overlay?.personId ?? fact.person_id;
    const targetPotId = overlay?.targetPotId ?? fact.target_pot_id;
    if (!personId) continue;

    const { data: claimed } = await supabaseAdmin
      .from("brain_facts")
      .update({
        status: "booking",
        person_id: personId,
        target_pot_id: targetPotId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", fact.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    try {
      if (treat.has(fact.id) && fact.matched_entry_id) {
        const { error: bookError } = await supabaseAdmin
          .from("brain_facts")
          .update({
            status: "booked",
            booked_entry_id: fact.matched_entry_id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", fact.id)
          .eq("status", "booking");
        if (bookError) throw bookError;
        booked += 1;
        continue;
      }

      const created = await createEntry(ctx.token, {
        potId: targetPotId,
        direction: fact.direction,
        amount: fact.amount,
        personId,
        entryDate: fact.entry_date,
        note: fact.note ?? fact.merchant ?? undefined,
      });
      if (!created.entryId) throw new Error("Failed to create entry");

      const { error: bookError } = await supabaseAdmin
        .from("brain_facts")
        .update({
          status: "booked",
          booked_entry_id: created.entryId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", fact.id)
        .eq("status", "booking");
      if (bookError) throw bookError;
      booked += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't book that row.";
      await supabaseAdmin
        .from("brain_facts")
        .update({
          status: "pending",
          raw: mergeRaw(fact.raw, { last_error: message }),
          updated_at: new Date().toISOString(),
        })
        .eq("id", fact.id)
        .eq("status", "booking");
      throw new Error(message);
    }
  }

  logBrainEvent("brain.confirm", {
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    pot_id: ctx.scope.id,
    booked,
    kind: "entries",
  });
  return { booked };
}

export async function dismissFacts(
  ctx: BrainContext,
  factIds: string[],
): Promise<{ dismissed: number }> {
  if (!canWriteEntries(ctx)) throw new Error("Not allowed to add entries");
  await reapStaleBookings(ctx.brain.id);

  const { data, error } = await supabaseAdmin
    .from("brain_facts")
    .update({ status: "dismissed", updated_at: new Date().toISOString() })
    .eq("brain_id", ctx.brain.id)
    .in("id", factIds)
    .in("status", ["pending", "booking"])
    .select("id");

  if (error) throw new Error("Couldn't skip those rows.");
  return { dismissed: data?.length ?? 0 };
}

export async function patchFact(
  ctx: BrainContext,
  input: {
    factId: string;
    personId?: string | undefined;
    targetPotId?: string | undefined;
    note?: string | null | undefined;
    entryDate?: string | undefined;
    amountMajor?: number | undefined;
  },
): Promise<{ ok: true }> {
  if (!canWriteEntries(ctx)) throw new Error("Not allowed to add entries");

  const patch: {
    person_id?: string;
    target_pot_id?: string;
    note?: string | null;
    entry_date?: string;
    amount?: number;
    updated_at: string;
  } = { updated_at: new Date().toISOString() };

  if (input.personId) {
    if (
      ctx.resolved.link.role === "scoped_editor" &&
      !ctx.resolved.link.allowed_person_ids.includes(input.personId)
    ) {
      throw new Error("Not allowed to add entries for this person");
    }
    patch.person_id = input.personId;
  }
  if (input.targetPotId) {
    if (!ctx.subtreeIds.has(input.targetPotId)) throw new Error("That jar isn't in scope.");
    patch.target_pot_id = input.targetPotId;
  }
  if (input.note !== undefined) patch.note = input.note;
  if (input.entryDate) patch.entry_date = input.entryDate;
  if (input.amountMajor !== undefined) {
    const amount = toMinorUnits(input.amountMajor);
    if (amount <= 0) throw new Error("Amount must be greater than zero.");
    patch.amount = amount;
  }

  const { data, error } = await supabaseAdmin
    .from("brain_facts")
    .update(patch)
    .eq("id", input.factId)
    .eq("brain_id", ctx.brain.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) throw new Error("Couldn't edit that row.");
  if (!data) throw new Error("That row is no longer pending.");
  return { ok: true };
}

export async function confirmAllocation(
  ctx: BrainContext,
  input: { toPotId: string; amountMajor: number; entryDate: string; note?: string | undefined },
): Promise<{ transferGroup: string; outEntryId: string; inEntryId: string }> {
  const role = ctx.resolved.link.role;
  if (role !== "owner" && role !== "editor") {
    throw new Error("Not allowed to move money between jars");
  }
  const amount = toMinorUnits(input.amountMajor);
  if (amount <= 0) throw new Error("Amount must be greater than zero.");
  if (!ctx.subtreeIds.has(input.toPotId)) throw new Error("That jar isn't in scope.");

  const moved = await allocateToSubJar(ctx.token, {
    fromPotId: ctx.scope.id,
    toPotId: input.toPotId,
    amount,
    entryDate: input.entryDate,
    note: input.note,
  });
  logBrainEvent("brain.confirm", {
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    pot_id: ctx.scope.id,
    kind: "allocate",
  });
  return moved;
}
