import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  allocateToSubJar,
  cancelRecurring,
  createEntry,
  deleteEntry,
  updateEntry,
  updateRecurring,
} from "@/lib/pots.server";
import { toMinorUnits } from "@/lib/jar-totals";
import { isRecurrenceFrequency } from "@/lib/recurrence";
import type { BrainContext } from "./access.server";
import { getProposalResolution, recordProposalResolution } from "./proposals.server";
import type { ProposalKind } from "./proposal-kinds";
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
    proposalId?: string | undefined;
    factIds: string[];
    overlays?:
      | Record<string, { personId?: string | undefined; targetPotId?: string | undefined }>
      | undefined;
    treatMatchedAsSame?: string[] | undefined;
  },
): Promise<{ booked: number; summary: string }> {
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
  let failed = 0;
  let firstError: string | null = null;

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
      failed += 1;
      const message = err instanceof Error ? err.message : "Couldn't book that row.";
      firstError = firstError ?? message;
      await supabaseAdmin
        .from("brain_facts")
        .update({
          status: "pending",
          raw: mergeRaw(fact.raw, { last_error: message }),
          updated_at: new Date().toISOString(),
        })
        .eq("id", fact.id)
        .eq("status", "booking");
    }
  }

  if (booked === 0 && failed > 0) {
    throw new Error(firstError ?? "Couldn't book those rows.");
  }

  logBrainEvent("brain.confirm", {
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    pot_id: ctx.scope.id,
    booked,
    failed,
    kind: "entries",
  });
  const summary =
    failed > 0
      ? `Booked ${booked} row${booked === 1 ? "" : "s"}. ${failed} failed (${firstError}).`
      : booked === 1
        ? "Booked 1 row."
        : `Booked ${booked} rows.`;
  if (input.proposalId) {
    await recordProposalResolution(ctx, {
      proposalId: input.proposalId,
      kind: "entries",
      outcome: "confirmed",
      summary,
    });
  }
  return { booked, summary };
}

export async function dismissFacts(
  ctx: BrainContext,
  factIds: string[],
  proposalId?: string | undefined,
): Promise<{ dismissed: number; summary: string }> {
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
  const dismissed = data?.length ?? 0;
  const summary = dismissed === 1 ? "Skipped 1 row." : `Skipped ${dismissed} rows.`;
  if (proposalId) {
    await recordProposalResolution(ctx, {
      proposalId,
      kind: "entries",
      outcome: "skipped",
      summary,
    });
  }
  return { dismissed, summary };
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
  input: {
    proposalId?: string | undefined;
    toPotId: string;
    amountMajor: number;
    entryDate: string;
    note?: string | undefined;
  },
): Promise<{ transferGroup: string; outEntryId: string; inEntryId: string; summary: string }> {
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
  const summary = "Filed money into the jar.";
  if (input.proposalId) {
    await recordProposalResolution(ctx, {
      proposalId: input.proposalId,
      kind: "allocate",
      outcome: "confirmed",
      summary,
    });
  }
  return { ...moved, summary };
}

export async function skipProposal(
  ctx: BrainContext,
  input: {
    proposalId: string;
    kind: ProposalKind;
    factIds?: string[] | undefined;
    summary?: string | undefined;
  },
): Promise<{ summary: string }> {
  if (input.kind === "entries" && input.factIds?.length) {
    const skipped = await dismissFacts(ctx, input.factIds, input.proposalId);
    return { summary: skipped.summary };
  }
  const summary = input.summary?.trim() || "Skipped.";
  const recorded = await recordProposalResolution(ctx, {
    proposalId: input.proposalId,
    kind: input.kind,
    outcome: "skipped",
    summary,
  });
  return { summary: recorded.summary };
}

export async function confirmChange(
  ctx: BrainContext,
  input: {
    proposalId: string;
    kind: Exclude<ProposalKind, "entries" | "allocate">;
    entryId?: string | undefined;
    ruleId?: string | undefined;
    potIdForWrite?: string | undefined;
    direction?: "in" | "out" | undefined;
    amountMajor?: number | undefined;
    entryDate?: string | undefined;
    nextDate?: string | undefined;
    note?: string | null | undefined;
    personId?: string | undefined;
    frequency?: string | undefined;
    paused?: boolean | undefined;
    endDate?: string | null | undefined;
    summary?: string | undefined;
  },
): Promise<{ summary: string }> {
  if (!canWriteEntries(ctx)) throw new Error("Not allowed to change the jar");
  const existing = await getProposalResolution(ctx, input.proposalId);
  if (existing) return { summary: existing.summary };

  const summary = await applyChange(ctx, input);
  const recorded = await recordProposalResolution(ctx, {
    proposalId: input.proposalId,
    kind: input.kind,
    outcome: "confirmed",
    summary,
  });
  logBrainEvent("brain.confirm", {
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    pot_id: ctx.scope.id,
    kind: input.kind,
  });
  return { summary: recorded.summary };
}

async function applyChange(
  ctx: BrainContext,
  input: {
    kind: Exclude<ProposalKind, "entries" | "allocate">;
    entryId?: string | undefined;
    ruleId?: string | undefined;
    potIdForWrite?: string | undefined;
    direction?: "in" | "out" | undefined;
    amountMajor?: number | undefined;
    entryDate?: string | undefined;
    nextDate?: string | undefined;
    note?: string | null | undefined;
    personId?: string | undefined;
    frequency?: string | undefined;
    paused?: boolean | undefined;
    endDate?: string | null | undefined;
    summary?: string | undefined;
  },
): Promise<string> {
  switch (input.kind) {
    case "edit_entry": {
      if (!input.entryId) throw new Error("Need the booked row to edit.");
      const amount = input.amountMajor !== undefined ? toMinorUnits(input.amountMajor) : undefined;
      await updateEntry(ctx.token, input.entryId, {
        potId: input.potIdForWrite ?? ctx.scope.id,
        ...(amount !== undefined ? { amount } : {}),
        ...(input.entryDate ? { entryDate: input.entryDate } : {}),
        ...(input.note !== undefined ? { note: input.note ?? undefined } : {}),
        ...(input.personId ? { personId: input.personId } : {}),
        ...(input.direction ? { direction: input.direction } : {}),
      });
      return input.summary?.trim() || "Updated the booked row.";
    }
    case "delete_entry": {
      if (!input.entryId) throw new Error("Need the booked row to delete.");
      await deleteEntry(ctx.token, input.entryId, input.potIdForWrite ?? ctx.scope.id);
      return input.summary?.trim() || "Removed the booked row.";
    }
    case "edit_repeat": {
      if (!input.ruleId) throw new Error("Need the repeat to edit.");
      const amount = input.amountMajor !== undefined ? toMinorUnits(input.amountMajor) : undefined;
      const frequency =
        input.frequency && isRecurrenceFrequency(input.frequency) ? input.frequency : undefined;
      await updateRecurring(ctx.token, input.ruleId, {
        ...(amount !== undefined ? { amount } : {}),
        ...(input.nextDate ? { nextDate: input.nextDate } : {}),
        ...(frequency ? { frequency } : {}),
        ...(input.paused !== undefined ? { paused: input.paused } : {}),
        ...(input.personId ? { personId: input.personId } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
      });
      return input.summary?.trim() || "Updated the repeat.";
    }
    case "create_repeat": {
      if (
        !input.direction ||
        input.amountMajor === undefined ||
        !input.entryDate ||
        !input.personId
      ) {
        throw new Error("A new repeat needs a direction, amount, date, and person.");
      }
      const frequency =
        input.frequency && isRecurrenceFrequency(input.frequency) ? input.frequency : "monthly";
      await createEntry(ctx.token, {
        potId: input.potIdForWrite ?? ctx.scope.id,
        direction: input.direction,
        amount: toMinorUnits(input.amountMajor),
        personId: input.personId,
        entryDate: input.entryDate,
        note: input.note ?? undefined,
        recurrence: {
          frequency,
          ...(input.endDate ? { endDate: input.endDate } : {}),
        },
      });
      return input.summary?.trim() || "Set up the repeat.";
    }
    case "cancel_repeat": {
      if (!input.ruleId) throw new Error("Need the repeat to cancel.");
      await cancelRecurring(ctx.token, input.ruleId);
      return input.summary?.trim() || "Stopped the repeat.";
    }
  }
}
