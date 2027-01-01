import type { D1PreparedStatement } from "@cloudflare/workers-types";
import type { Json } from "@/db/types";
import { getDb } from "@/lib/cf-env.server";
import { parseJson, placeholders, type RawRow } from "@/db/mappers";
import { buildAuditStatement, resolveAuditActor } from "@/lib/audit.server";
import {
  allocateToSubJar,
  cancelRecurring,
  createEntry,
  deleteEntry,
  updateEntry,
  updateRecurring,
} from "@/lib/pots.server";
import { toMinorUnits } from "@/lib/jar-totals";
import type { BrainContext } from "./access.server";
import { getProposalResolution, recordProposalResolution } from "./proposals.server";
import type { ChangeProposal } from "./proposal-schema";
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
  entry_state: "pending" | "posted";
  external_id: string | null;
  account_ref: string | null;
  raw: Json;
};

async function reapStaleBookings(brainId: string): Promise<void> {
  const db = await getDb();
  const cutoff = new Date(Date.now() - STALE_BOOKING_MS).toISOString();
  await db
    .prepare(
      `UPDATE brain_facts
       SET status = 'pending', updated_at = ?
       WHERE brain_id = ? AND status = 'booking' AND updated_at < ?`,
    )
    .bind(new Date().toISOString(), brainId, cutoff)
    .run();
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

  if (input.factIds.length === 0) {
    return { booked: 0, summary: "No rows booked." };
  }

  const db = await getDb();
  const factsRes = await db
    .prepare(
      `SELECT id, person_id, target_pot_id, direction, amount, entry_date, note, merchant, matched_entry_id, entry_state, external_id, account_ref, raw
       FROM brain_facts
       WHERE brain_id = ? AND id IN (${placeholders(input.factIds.length)}) AND status = 'pending'`,
    )
    .bind(ctx.brain.id, ...input.factIds)
    .all<RawRow>();

  const facts: FactRow[] = (factsRes.results ?? []).map((row) => ({
    ...(row as unknown as FactRow),
    entry_state: row["entry_state"] === "pending" ? "pending" : "posted",
    external_id: (row["external_id"] as string | null) ?? null,
    account_ref: (row["account_ref"] as string | null) ?? null,
    raw: parseJson<Json>(row["raw"], {}),
  }));

  if (facts.length !== input.factIds.length) {
    throw new Error("Some of those rows are no longer pending.");
  }

  const treat = new Set(input.treatMatchedAsSame ?? []);
  const overlays = input.overlays ?? {};
  const personRequired = ctx.settings?.person_required ?? true;

  for (const fact of facts) {
    const overlay = overlays[fact.id];
    const personId = overlay?.personId ?? fact.person_id;
    const targetPotId = overlay?.targetPotId ?? fact.target_pot_id;
    if ((personRequired || ctx.resolved.link.role === "scoped_editor") && !personId) {
      throw new Error("Pick a person before confirming.");
    }
    if (!ctx.subtreeIds.has(targetPotId)) throw new Error("That jar isn't in scope.");
    if (
      ctx.resolved.link.role === "scoped_editor" &&
      (!personId || !ctx.resolved.link.allowed_person_ids.includes(personId))
    ) {
      throw new Error("Not allowed to add entries for this person");
    }
  }

  const audit = await resolveAuditActor(ctx.resolved.link.id, "jar_brain");
  const subtreeIds = [...ctx.subtreeIds];

  let booked = 0;
  let failed = 0;
  let firstError: string | null = null;

  for (const fact of facts) {
    const overlay = overlays[fact.id];
    const personId = overlay?.personId ?? fact.person_id ?? null;
    const targetPotId = overlay?.targetPotId ?? fact.target_pot_id;
    if ((personRequired || ctx.resolved.link.role === "scoped_editor") && !personId) continue;

    const claimed = await db
      .prepare(
        `UPDATE brain_facts
         SET status = 'booking', person_id = ?, target_pot_id = ?, updated_at = ?
         WHERE id = ? AND status = 'pending'
         RETURNING id`,
      )
      .bind(personId, targetPotId, new Date().toISOString(), fact.id)
      .first<{ id: string }>();
    if (!claimed) continue;

    try {
      if (treat.has(fact.id) && fact.matched_entry_id) {
        const nowIso = new Date().toISOString();
        await db.batch([
          db
            .prepare(
              `UPDATE brain_facts
               SET status = 'booked', booked_entry_id = ?, updated_at = ?
               WHERE id = ? AND status = 'booking'`,
            )
            .bind(fact.matched_entry_id, nowIso, fact.id),
          buildAuditStatement(db, {
            rootPotId: ctx.resolved.pot.id,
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

      if (personId) {
        const activePerson = await db
          .prepare(
            `SELECT id FROM people
             WHERE id = ? AND pot_id IN (${placeholders(subtreeIds.length)}) AND deleted_at IS NULL
             LIMIT 1`,
          )
          .bind(personId, ...subtreeIds)
          .first<{ id: string }>();
        if (!activePerson) throw new Error("That person isn't in this jar");
      }

      let pendingToMatchId: string | null = null;
      if (fact.entry_state === "posted" && fact.matched_entry_id) {
        const matchedState = await db
          .prepare(`SELECT state FROM entry_states WHERE entry_id = ? LIMIT 1`)
          .bind(fact.matched_entry_id)
          .first<{ state: string }>();
        if (matchedState?.state === "pending") {
          pendingToMatchId = fact.matched_entry_id;
        }
      }

      const entryId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const noteText = fact.note ?? fact.merchant ?? null;

      const batchStmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO entries (id, pot_id, direction, amount, person_id, entry_date, note)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            entryId,
            targetPotId,
            fact.direction,
            fact.amount,
            personId,
            fact.entry_date,
            noteText,
          ),
      ];

      if (fact.entry_state === "pending" || fact.external_id || fact.account_ref) {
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
            .bind(entryId, fact.entry_state, fact.account_ref, fact.external_id, nowIso),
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
            .bind(entryId, nowIso, nowIso, pendingToMatchId),
        );
      }

      batchStmts.push(
        db
          .prepare(
            `UPDATE brain_facts
             SET status = 'booked', booked_entry_id = ?, updated_at = ?
             WHERE id = ? AND status = 'booking'`,
          )
          .bind(entryId, nowIso, fact.id),
        buildAuditStatement(db, {
          rootPotId: ctx.resolved.pot.id,
          actor: audit.actor,
          source: audit.source,
          action: "create",
          entity: "entry",
          entityId: entryId,
          after: {
            pot_id: targetPotId,
            direction: fact.direction,
            amount: fact.amount,
            person_id: personId,
            entry_date: fact.entry_date,
            note: noteText,
            entry_state: fact.entry_state,
          },
        }),
        buildAuditStatement(db, {
          rootPotId: ctx.resolved.pot.id,
          actor: audit.actor,
          source: audit.source,
          action: "confirm",
          entity: "brain_fact",
          entityId: fact.id,
          after: { booked_entry_id: entryId },
        }),
      );

      await db.batch(batchStmts);
      booked += 1;
    } catch (err) {
      failed += 1;
      const message = err instanceof Error ? err.message : "Couldn't book that row.";
      firstError = firstError ?? message;
      // Atomic batch failed so no entry was committed; safe to release claim back to pending.
      await db
        .prepare(
          `UPDATE brain_facts
           SET status = 'pending', raw = ?, updated_at = ?
           WHERE id = ? AND status = 'booking'`,
        )
        .bind(JSON.stringify(mergeRaw(fact.raw, { last_error: message })), new Date().toISOString(), fact.id)
        .run();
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
      ? `${booked} row${booked === 1 ? "" : "s"} booked. ${failed} failed (${firstError}).`
      : booked === 1
        ? "1 row booked."
        : `${booked} rows booked.`;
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

  let dismissed = 0;
  if (factIds.length > 0) {
    const db = await getDb();
    const res = await db
      .prepare(
        `UPDATE brain_facts
         SET status = 'dismissed', updated_at = ?
         WHERE brain_id = ? AND id IN (${placeholders(factIds.length)}) AND status IN ('pending', 'booking')
         RETURNING id`,
      )
      .bind(new Date().toISOString(), ctx.brain.id, ...factIds)
      .all<{ id: string }>();
    dismissed = res.results?.length ?? 0;
  }

  const summary =
    dismissed === 0
      ? "No rows were waiting."
      : dismissed === 1
        ? "1 row was not booked."
        : `${dismissed} rows were not booked.`;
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

  const sets: string[] = ["updated_at = ?"];
  const params: unknown[] = [new Date().toISOString()];

  if (input.personId) {
    if (
      ctx.resolved.link.role === "scoped_editor" &&
      !ctx.resolved.link.allowed_person_ids.includes(input.personId)
    ) {
      throw new Error("Not allowed to add entries for this person");
    }
    sets.push("person_id = ?");
    params.push(input.personId);
  }
  if (input.targetPotId) {
    if (!ctx.subtreeIds.has(input.targetPotId)) throw new Error("That jar isn't in scope.");
    sets.push("target_pot_id = ?");
    params.push(input.targetPotId);
  }
  if (input.note !== undefined) {
    sets.push("note = ?");
    params.push(input.note);
  }
  if (input.entryDate) {
    sets.push("entry_date = ?");
    params.push(input.entryDate);
  }
  if (input.amountMajor !== undefined) {
    const amount = toMinorUnits(input.amountMajor);
    if (amount <= 0) throw new Error("Amount must be greater than zero.");
    sets.push("amount = ?");
    params.push(amount);
  }

  const db = await getDb();
  const updated = await db
    .prepare(
      `UPDATE brain_facts
       SET ${sets.join(", ")}
       WHERE id = ? AND brain_id = ? AND status = 'pending'
       RETURNING id`,
    )
    .bind(...params, input.factId, ctx.brain.id)
    .first<{ id: string }>();

  if (!updated) throw new Error("That row is no longer pending.");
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
    auditSource: "jar_brain",
  });
  logBrainEvent("brain.confirm", {
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    pot_id: ctx.scope.id,
    kind: "allocate",
  });
  const summary = "Moved money into the jar.";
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
  const summary = input.summary?.trim() || "Nothing changed.";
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
  proposal: ChangeProposal,
): Promise<{ summary: string }> {
  if (!canWriteEntries(ctx)) throw new Error("Not allowed to change the jar");
  const existing = await getProposalResolution(ctx, proposal.proposalId);
  if (existing) return { summary: existing.summary };

  const summary = await applyChange(ctx, proposal);
  const recorded = await recordProposalResolution(ctx, {
    proposalId: proposal.proposalId,
    kind: proposal.kind,
    outcome: "confirmed",
    summary,
  });
  logBrainEvent("brain.confirm", {
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    pot_id: ctx.scope.id,
    kind: proposal.kind,
  });
  return { summary: recorded.summary };
}

async function applyChange(ctx: BrainContext, proposal: ChangeProposal): Promise<string> {
  const personRequired = ctx.settings?.person_required ?? true;
  switch (proposal.kind) {
    case "edit_entry": {
      await updateEntry(ctx.token, proposal.entry_id, {
        potId: proposal.pot_id,
        amount: proposal.after.amount,
        entryDate: proposal.after.entry_date,
        note: proposal.after.note,
        ...(proposal.after.person_id ? { personId: proposal.after.person_id } : {}),
        direction: proposal.after.direction,
        auditSource: "jar_brain",
      });
      return proposal.summary.trim() || "Updated the entry.";
    }
    case "delete_entry": {
      await deleteEntry(ctx.token, proposal.entry_id, proposal.pot_id, "jar_brain");
      return proposal.summary.trim() || "Removed the entry.";
    }
    case "edit_repeat": {
      await updateRecurring(ctx.token, proposal.rule_id, {
        amount: proposal.after.amount,
        nextDate: proposal.after.next_date,
        frequency: proposal.after.frequency,
        paused: proposal.after.paused,
        ...(proposal.after.person_id ? { personId: proposal.after.person_id } : {}),
        note: proposal.after.note,
        auditSource: "jar_brain",
      });
      return proposal.summary.trim() || "Updated the repeat.";
    }
    case "create_repeat": {
      if ((personRequired || ctx.resolved.link.role === "scoped_editor") && !proposal.person_id) {
        throw new Error("A new repeat needs a person.");
      }
      await createEntry(ctx.token, {
        potId: proposal.pot_id,
        direction: proposal.direction,
        amount: proposal.amount_minor,
        personId: proposal.person_id ?? null,
        entryDate: proposal.entry_date,
        ...(proposal.note ? { note: proposal.note } : {}),
        recurrence: {
          frequency: proposal.frequency,
          ...(proposal.end_date ? { endDate: proposal.end_date } : {}),
        },
        auditSource: "jar_brain",
      });
      return proposal.summary.trim() || "Set up the repeat.";
    }
    case "cancel_repeat": {
      await cancelRecurring(ctx.token, proposal.rule_id, "jar_brain");
      return proposal.summary.trim() || "Stopped the repeat.";
    }
  }
}
