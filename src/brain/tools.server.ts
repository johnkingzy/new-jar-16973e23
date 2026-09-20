import { tool } from "ai";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { summariseUpcoming, todayISO } from "@/lib/jar-format";
import type { UpcomingItem } from "@/lib/jar-types";
import { collectSubtreeIds, computeJarTotals, toMinorUnits } from "@/lib/jar-totals";
import { applyDueRecurring, type Entry } from "@/lib/pots.server";
import { isRecurrenceFrequency } from "@/lib/recurrence";
import type { BrainContext } from "./access.server";
import { searchDocuments, wrapSearchMatches } from "./collections.server";
import { assertEntryDate, isWeekendIso, resolveRelativeDate, type RelativeDate } from "./dates";
import { insertChatFact } from "./facts.server";
import { enqueueIndexJob } from "./ingest.server";
import { assertRateLimit } from "./rate-limit.server";
import { toUpcomingToolItem } from "./upcoming-tool";
import { recordUsage } from "./usage.server";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const relative = z.enum(["today", "yesterday", "last_friday", "this_friday", "last_week_start"]);

function isFinished(endDate: string | null, nextDate: string): boolean {
  return Boolean(endDate && nextDate > endDate);
}

async function subtreeBrainIds(ctx: BrainContext): Promise<string[]> {
  const cached = (ctx as unknown as { _cachedBrainIds?: string[] })._cachedBrainIds;
  if (cached) return cached;
  const ids = [...ctx.subtreeIds];
  if (ids.length === 0) return [];
  const { data, error } = await supabaseAdmin.from("jar_brains").select("id").in("pot_id", ids);
  if (error) throw new Error("Couldn't load brains.");
  const brainIds = (data ?? []).map((row) => row.id);
  (ctx as unknown as { _cachedBrainIds?: string[] })._cachedBrainIds = brainIds;
  return brainIds;
}

async function loadSubtreeEntries(
  ctx: BrainContext,
  potId?: string | undefined,
  opts?: { date_from?: string | undefined; date_to?: string | undefined } | undefined,
): Promise<Entry[]> {
  await applyDueRecurring(ctx.linkTreeIds);
  const scopeId = potId ?? ctx.scope.id;
  if (!ctx.subtreeIds.has(scopeId)) throw new Error("That jar isn't in scope.");
  const ids = [...ctx.subtreeIds];
  let query = supabaseAdmin
    .from("entries")
    .select("*")
    .in("pot_id", ids);
  if (opts?.date_from) query = query.gte("entry_date", opts.date_from);
  if (opts?.date_to) query = query.lte("entry_date", opts.date_to);
  const { data, error } = await query
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error("Couldn't load Activity.");
  return (data ?? []) as Entry[];
}

export async function listPeopleRows(
  ctx: BrainContext,
  opts: { includeArchived?: boolean } = {},
): Promise<Array<{ id: string; name: string; archived: boolean; pot_id: string }>> {
  let query = supabaseAdmin
    .from("people")
    .select("id, name, archived, pot_id")
    .in("pot_id", ctx.linkTreeIds)
    .order("name");

  if (!opts.includeArchived) {
    query = query.eq("archived", false);
  }

  const { data, error } = await query;
  if (error) throw new Error("Couldn't load people.");

  // Also include people who are tagged on entries or repeats in this tree even if their pot_id sits outside
  const [{ data: entryPeople }, { data: recurringPeople }] = await Promise.all([
    supabaseAdmin
      .from("entries")
      .select("people(id, name, archived, pot_id)")
      .in("pot_id", ctx.linkTreeIds)
      .not("person_id", "is", null),
    supabaseAdmin
      .from("recurring_entries")
      .select("people(id, name, archived, pot_id)")
      .in("pot_id", ctx.linkTreeIds)
      .not("person_id", "is", null),
  ]);

  const byId = new Map((data ?? []).map((p) => [p.id, p]));
  type TaggedPerson = { id: string; name: string; archived?: boolean; pot_id?: string };
  for (const row of [...(entryPeople ?? []), ...(recurringPeople ?? [])]) {
    const raw = (row as { people?: unknown }).people;
    const p = Array.isArray(raw) ? raw[0] : raw;
    if (p && typeof p === "object" && typeof (p as Record<string, unknown>)["id"] === "string") {
      const rec = p as TaggedPerson;
      const isArchived = Boolean(rec.archived);
      if (!opts.includeArchived && isArchived) continue;
      const person = {
        id: rec.id,
        name: rec.name,
        archived: isArchived,
        pot_id: rec.pot_id ?? "",
      };
      if (!byId.has(person.id)) {
        byId.set(person.id, person);
      }
    }
  }

  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function resolveDate(input: {
  entry_date?: string | undefined;
  relative?: RelativeDate | undefined;
}): string {
  if (input.relative) return resolveRelativeDate(input.relative);
  if (input.entry_date) return assertEntryDate(input.entry_date);
  throw new Error("Need a date or a relative word (today, Friday, last week).");
}

export function buildJarTools(ctx: BrainContext) {
  const viewer = ctx.resolved.link.role === "viewer";
  const canAllocate = ctx.resolved.link.role === "owner" || ctx.resolved.link.role === "editor";

  const query_ledger = tool({
    description:
      "Settled and upcoming entries already in Activity. Amounts are integer minor units. Use this for booked money, not for uploaded-but-unconfirmed rows.",
    inputSchema: z.object({
      date_from: isoDate.optional(),
      date_to: isoDate.optional(),
      direction: z.enum(["in", "out"]).optional(),
      person_id: z.string().uuid().optional(),
      pot_id: z.string().uuid().optional(),
      note_contains: z.string().max(80).optional(),
      settled: z.enum(["settled", "upcoming", "any"]).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    execute: async (input) => {
      const today = todayISO();
      const entries = await loadSubtreeEntries(ctx, input.pot_id, {
        date_from: input.date_from,
        date_to: input.date_to,
      });
      const settledMode = input.settled ?? "settled";
      const matched = entries.filter((entry) => {
        if (!ctx.subtreeIds.has(entry.pot_id)) return false;
        if (input.pot_id && entry.pot_id !== input.pot_id) return false;
        if (input.direction && entry.direction !== input.direction) return false;
        if (input.person_id && entry.person_id !== input.person_id) return false;
        if (input.date_from && entry.entry_date < input.date_from) return false;
        if (input.date_to && entry.entry_date > input.date_to) return false;
        if (
          input.note_contains &&
          !(entry.note ?? "").toLowerCase().includes(input.note_contains.toLowerCase())
        ) {
          return false;
        }
        if (settledMode === "settled" && entry.entry_date > today) return false;
        if (settledMode === "upcoming" && entry.entry_date <= today) return false;
        return true;
      });
      const sql_sum_in = matched
        .filter((e) => e.direction === "in")
        .reduce((s, e) => s + e.amount, 0);
      const sql_sum_out = matched
        .filter((e) => e.direction === "out")
        .reduce((s, e) => s + e.amount, 0);
      const limit = input.limit ?? 50;
      return {
        rows: matched.slice(0, limit).map((e) => ({
          id: e.id,
          pot_id: e.pot_id,
          direction: e.direction,
          amount: e.amount,
          entry_date: e.entry_date,
          person_id: e.person_id,
          note: e.note,
          recurring_entry_id: e.recurring_entry_id,
          is_transfer: Boolean(e.transfer_group),
        })),
        sql_sum_in,
        sql_sum_out,
        truncated: matched.length > limit,
      };
    },
  });

  const query_facts = tool({
    description:
      "Brain facts from uploads and typed chat. Default status is pending. Not the glass.",
    inputSchema: z.object({
      status: z.enum(["pending", "booked", "dismissed", "any"]).optional(),
      date_from: isoDate.optional(),
      date_to: isoDate.optional(),
      direction: z.enum(["in", "out"]).optional(),
      merchant_contains: z.string().max(80).optional(),
      amount_min: z.number().int().min(1).optional(),
      amount_max: z.number().int().min(1).optional(),
      weekend_only: z.boolean().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    execute: async (input) => {
      const brainIds = await subtreeBrainIds(ctx);
      if (brainIds.length === 0) {
        return { rows: [], sql_sum_in: 0, sql_sum_out: 0, truncated: false };
      }
      let q = supabaseAdmin
        .from("brain_facts")
        .select(
          "id, direction, amount, entry_date, merchant, note, person_id, target_pot_id, status",
        )
        .in("brain_id", brainIds);
      const status = input.status ?? "pending";
      if (status === "pending") q = q.in("status", ["pending", "booking"]);
      else if (status !== "any") q = q.eq("status", status);
      if (input.direction) q = q.eq("direction", input.direction);
      if (input.date_from) q = q.gte("entry_date", input.date_from);
      if (input.date_to) q = q.lte("entry_date", input.date_to);
      if (input.amount_min) q = q.gte("amount", input.amount_min);
      if (input.amount_max) q = q.lte("amount", input.amount_max);
      const { data, error } = await q.order("entry_date", { ascending: false });
      if (error) throw new Error("Couldn't load brain facts.");
      let matched = data ?? [];
      if (input.merchant_contains) {
        const needle = input.merchant_contains.toLowerCase();
        matched = matched.filter((row) => (row.merchant ?? "").toLowerCase().includes(needle));
      }
      if (input.weekend_only) matched = matched.filter((row) => isWeekendIso(row.entry_date));
      const sql_sum_in = matched
        .filter((e) => e.direction === "in")
        .reduce((s, e) => s + e.amount, 0);
      const sql_sum_out = matched
        .filter((e) => e.direction === "out")
        .reduce((s, e) => s + e.amount, 0);
      const limit = input.limit ?? 50;
      return {
        rows: matched.slice(0, limit),
        sql_sum_in,
        sql_sum_out,
        truncated: matched.length > limit,
      };
    },
  });

  const get_totals = tool({
    description:
      "Balance, in, out for the open jar. Same rules as the Overview glass. Always call this instead of adding rows yourself.",
    inputSchema: z.object({
      pot_id: z.string().uuid().optional(),
    }),
    execute: async (input) => {
      const scopeId = input.pot_id ?? ctx.scope.id;
      if (!ctx.subtreeIds.has(scopeId)) throw new Error("That jar isn't in scope.");
      const entries = await loadSubtreeEntries(ctx, scopeId);
      const effective = collectSubtreeIds(ctx.tree, scopeId);
      const { own, totals } = computeJarTotals(scopeId, effective, entries, todayISO());
      return { own, totals, as_of: todayISO() };
    },
  });

  const list_people = tool({
    description: "People on this jar tree. Use ids when staging an entry.",
    inputSchema: z.object({}),
    execute: async () => {
      const people = await listPeopleRows(ctx);
      return people.map((p) => ({ id: p.id, name: p.name }));
    },
  });

  const list_sub_jars = tool({
    description: "Sub-jars inside the open jar. No balances.",
    inputSchema: z.object({}),
    execute: async () => {
      const descendants = ctx.tree.filter((p) => ctx.subtreeIds.has(p.id) && p.id !== ctx.scope.id);
      return descendants.map((p) => ({
        id: p.id,
        name: p.name,
        parent_pot_id: p.parent_pot_id,
        direct: p.parent_pot_id === ctx.scope.id,
      }));
    },
  });

  const list_upcoming = tool({
    description:
      "Repeats and future-dated entries. Recurring items have ruleId (no entryId). jarName is only set when the item lives in a sub-jar. Paused items are listed but not owed.",
    inputSchema: z.object({}),
    execute: async () => {
      await applyDueRecurring(ctx.linkTreeIds);
      const today = todayISO();
      const entries = await loadSubtreeEntries(ctx);
      const { data: recurringRows } = await supabaseAdmin
        .from("recurring_entries")
        .select("*")
        .in("pot_id", [...ctx.subtreeIds]);
      const nameById = new Map(ctx.tree.map((n) => [n.id, n.name]));
      const upcoming: UpcomingItem[] = [];
      for (const entry of entries) {
        if (!ctx.subtreeIds.has(entry.pot_id)) continue;
        if (entry.entry_date <= today) continue;
        const internal = Boolean(
          entry.transfer_pot_id && ctx.subtreeIds.has(entry.transfer_pot_id),
        );
        if (internal && entry.pot_id !== ctx.scope.id) continue;
        upcoming.push({
          key: `entry:${entry.id}`,
          kind: "entry",
          entryId: entry.id,
          ruleId: entry.recurring_entry_id,
          potId: entry.pot_id,
          jarName: entry.pot_id === ctx.scope.id ? null : (nameById.get(entry.pot_id) ?? null),
          direction: entry.direction,
          amount: entry.amount,
          personId: entry.person_id,
          note: entry.note,
          date: entry.entry_date,
          frequency: null,
          paused: false,
          isTransfer: Boolean(entry.transfer_pot_id),
        });
      }
      for (const row of recurringRows ?? []) {
        if (!ctx.subtreeIds.has(row.pot_id)) continue;
        if (isFinished(row.end_date, row.next_date)) continue;
        upcoming.push({
          key: `rule:${row.id}`,
          kind: "recurring",
          entryId: null,
          ruleId: row.id,
          potId: row.pot_id,
          jarName: row.pot_id === ctx.scope.id ? null : (nameById.get(row.pot_id) ?? null),
          direction: row.direction,
          amount: row.amount,
          personId: row.person_id,
          note: row.note,
          date: row.paused && row.next_date < today ? today : row.next_date,
          frequency: isRecurrenceFrequency(row.frequency) ? row.frequency : "monthly",
          paused: row.paused,
          isTransfer: false,
        });
      }
      upcoming.sort((a, b) => a.date.localeCompare(b.date));
      const { own } = computeJarTotals(ctx.scope.id, ctx.subtreeIds, entries, today);
      const commitments = summariseUpcoming(own.balance, upcoming);
      return {
        items: upcoming.map(toUpcomingToolItem),
        owed_out: commitments.out,
        owed_in: commitments.in,
      };
    },
  });

  const search_documents = tool({
    description:
      "Semantic/keyword search over original uploads in this jar and its sub-jars. Use for 'what does the statement say', not for summing money.",
    inputSchema: z.object({
      query: z.string().min(1).max(500),
      source_id: z.string().uuid().optional(),
    }),
    execute: async (input) => {
      const brainIds = await subtreeBrainIds(ctx);
      const { data: brains, error: brainError } = await supabaseAdmin
        .from("jar_brains")
        .select("id, xai_collection_id")
        .in("id", brainIds.length ? brainIds : [ctx.brain.id]);
      if (brainError) throw new Error("Couldn't load brains.");

      let sourceQuery = supabaseAdmin
        .from("brain_sources")
        .select("id, filename, mime, index_status, xai_file_id, brain_id")
        .in("brain_id", brainIds.length ? brainIds : [ctx.brain.id]);
      if (input.source_id) sourceQuery = sourceQuery.eq("id", input.source_id);
      const { data: sources, error } = await sourceQuery;
      if (error) throw new Error("Couldn't load uploads.");
      const rows = sources ?? [];
      if (rows.length === 0) {
        return input.source_id
          ? { error: "not_found" as const }
          : { error: "not_indexed" as const };
      }

      const indexable = new Set([
        "application/pdf",
        "text/plain",
        "text/csv",
        "application/json",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ]);
      for (const source of rows) {
        if (source.index_status !== "ready" && indexable.has(source.mime)) {
          await enqueueIndexJob(source.id);
        }
      }

      const ready = rows.filter((row) => row.index_status === "ready" && row.xai_file_id);
      if (ready.length === 0) {
        return { error: "not_indexed" as const, status: "indexing" as const };
      }

      const collectionByBrain = new Map(
        (brains ?? []).map((row) => [row.id, row.xai_collection_id]),
      );
      const collectionIds = [
        ...new Set(
          ready
            .map((row) => collectionByBrain.get(row.brain_id))
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (collectionIds.length === 0) {
        return { error: "not_indexed" as const, status: "indexing" as const };
      }

      await assertRateLimit(ctx, "search");
      const matches = await searchDocuments({
        query: input.query,
        collectionIds,
        limit: 8,
      });
      await recordUsage({
        brainId: ctx.brain.id,
        userId: ctx.userId,
        potId: ctx.scope.id,
        kind: "search",
        evt: "brain.search.finish",
      });
      const wanted = new Set(ready.map((row) => row.xai_file_id).filter(Boolean) as string[]);
      const filenameByFileId: Record<string, string> = {};
      for (const row of ready) {
        if (row.xai_file_id) filenameByFileId[row.xai_file_id] = row.filename;
      }
      return {
        documents: wrapSearchMatches(
          matches.filter((match) => wanted.has(match.file_id)),
          filenameByFileId,
        ),
      };
    },
  });

  const get_source_status = tool({
    description: "Upload/extract progress for a source in this brain.",
    inputSchema: z.object({
      source_id: z.string().uuid(),
    }),
    execute: async (input) => {
      const brainIds = await subtreeBrainIds(ctx);
      const { data, error } = await supabaseAdmin
        .from("brain_sources")
        .select("id, filename, status, index_status, fact_count, truncated, error")
        .eq("id", input.source_id)
        .in("brain_id", brainIds.length ? brainIds : [ctx.brain.id])
        .maybeSingle();
      if (error) throw new Error("Couldn't load that upload.");
      if (!data) return { error: "not_found" as const };
      return data;
    },
  });

  const propose_entries = viewer
    ? null
    : tool({
        description:
          "Stage pending facts as a proposal card. Does not write the ledger. User must tap Confirm in the UI.",
        inputSchema: z.object({
          fact_ids: z.array(z.string().uuid()).max(100).optional(),
          new_entry: z
            .object({
              direction: z.enum(["in", "out"]),
              amount: z
                .number()
                .gt(0)
                .describe(
                  "Amount in MAJOR currency units (e.g. 45.50 for $45.50, 100 for $100.00). DO NOT pass integer minor units/cents. If converting from query_facts or query_ledger results, divide minor units by 100 first.",
                ),
              entry_date: isoDate.optional(),
              relative: relative.optional(),
              person_id: z.string().uuid().optional(),
              person_name: z.string().max(100).optional(),
              note: z.string().max(200).optional(),
              target_pot_id: z.string().uuid().optional(),
            })
            .optional(),
          target_pot_id: z.string().uuid().optional(),
          person_id: z.string().uuid().optional(),
        }),
        execute: async (input) => {
          const overlays: Record<string, { personId?: string; targetPotId?: string }> = {};
          const facts: Array<{
            id: string;
            person_id: string | null;
            target_pot_id: string;
            amount: number;
            entry_date: string;
            direction: "in" | "out";
            note: string | null;
            merchant: string | null;
          }> = [];

          if (input.fact_ids?.length) {
            const brainIds = await subtreeBrainIds(ctx);
            const { data, error } = await supabaseAdmin
              .from("brain_facts")
              .select("id, person_id, target_pot_id, amount, entry_date, direction, note, merchant")
              .in("brain_id", brainIds.length ? brainIds : [ctx.brain.id])
              .in("id", input.fact_ids);
            if (error) throw new Error("Couldn't load those rows.");
            for (const row of data ?? []) {
              facts.push(row);
              const personId = input.person_id;
              const targetPotId = input.target_pot_id;
              if (personId || targetPotId) {
                overlays[row.id] = {
                  ...(personId ? { personId } : {}),
                  ...(targetPotId ? { targetPotId } : {}),
                };
              }
            }
          }

          if (input.new_entry) {
            const amountMinor = toMinorUnits(input.new_entry.amount);
            if (amountMinor <= 0) throw new Error("Amount must be greater than zero.");
            const entryDate = resolveDate({
              entry_date: input.new_entry.entry_date,
              relative: input.new_entry.relative,
            });
            let personId = input.new_entry.person_id ?? input.person_id ?? null;
            let needsName = false;
            if (!personId && input.new_entry.person_name) {
              const people = await listPeopleRows(ctx);
              const needle = input.new_entry.person_name.trim().toLowerCase();
              const exact = people.filter((p) => p.name.toLowerCase() === needle);
              const prefix = people.filter((p) => p.name.toLowerCase().startsWith(needle));
              const hits = exact.length === 1 ? exact : prefix.length === 1 ? prefix : [];
              if (hits.length === 1) personId = hits[0]!.id;
              else needsName = true;
            }
            const targetPotId =
              input.new_entry.target_pot_id ?? input.target_pot_id ?? ctx.scope.id;
            if (!ctx.subtreeIds.has(targetPotId)) throw new Error("That jar isn't in scope.");
            const row = await insertChatFact(ctx, {
              direction: input.new_entry.direction,
              amountMinor,
              entryDate,
              personId,
              personName: input.new_entry.person_name ?? null,
              note: input.new_entry.note ?? null,
              targetPotId,
              merchant: null,
            });
            facts.push(row);
            if (needsName) overlays[row.id] = overlays[row.id] ?? {};
          }

          const needs_person = facts.some((f) => {
            const overlay = overlays[f.id];
            return !(overlay?.personId ?? f.person_id);
          });

          return {
            proposalId: crypto.randomUUID(),
            kind: "entries" as const,
            facts,
            overlays,
            needs_person,
          };
        },
      });

  function assertPersonAllowed(personId: string | null) {
    if (ctx.resolved.link.role !== "scoped_editor") return;
    if (!personId || !ctx.resolved.link.allowed_person_ids.includes(personId)) {
      throw new Error("Not allowed for this person");
    }
  }

  async function loadScopedEntry(entryId: string) {
    const { data, error } = await supabaseAdmin
      .from("entries")
      .select("*")
      .eq("id", entryId)
      .maybeSingle();
    if (error) throw new Error("Couldn't load that row.");
    if (!data || !ctx.subtreeIds.has(data.pot_id)) {
      throw new Error("That row isn't in this jar.");
    }
    assertPersonAllowed(data.person_id);
    return data as Entry;
  }

  async function loadScopedRule(ruleId: string) {
    const { data, error } = await supabaseAdmin
      .from("recurring_entries")
      .select("*")
      .eq("id", ruleId)
      .maybeSingle();
    if (error) throw new Error("Couldn't load that repeat.");
    if (!data || !ctx.subtreeIds.has(data.pot_id)) {
      throw new Error("That repeat isn't in this jar.");
    }
    assertPersonAllowed(data.person_id);
    return data;
  }

  const propose_edit_entry = viewer
    ? null
    : tool({
        description:
          "Stage an edit of an already booked Activity row. Replaces that row. Does not insert a second line. User taps Confirm.",
        inputSchema: z.object({
          entry_id: z.string().uuid(),
          amount: z.number().gt(0).optional(),
          entry_date: isoDate.optional(),
          relative: relative.optional(),
          note: z.string().max(200).nullable().optional(),
          person_id: z.string().uuid().optional(),
          person_name: z.string().max(100).optional(),
        }),
        execute: async (input) => {
          const entry = await loadScopedEntry(input.entry_id);
          if (entry.transfer_group) {
            throw new Error(
              "Money moved between jars can't be edited here. Remove it and move it again.",
            );
          }
          let personId = input.person_id ?? null;
          if (!personId && input.person_name) {
            const people = await listPeopleRows(ctx);
            const needle = input.person_name.trim().toLowerCase();
            const hits = people.filter((p) => p.name.toLowerCase() === needle);
            if (hits.length === 1) personId = hits[0]!.id;
          }
          const entryDate =
            input.relative || input.entry_date
              ? resolveDate({ entry_date: input.entry_date, relative: input.relative })
              : undefined;
          const amountMinor = input.amount !== undefined ? toMinorUnits(input.amount) : undefined;
          return {
            proposalId: crypto.randomUUID(),
            kind: "edit_entry" as const,
            entry_id: entry.id,
            pot_id: entry.pot_id,
            before: {
              amount: entry.amount,
              entry_date: entry.entry_date,
              note: entry.note,
              person_id: entry.person_id,
              direction: entry.direction,
            },
            after: {
              amount: amountMinor ?? entry.amount,
              amount_major: amountMinor !== undefined ? input.amount : entry.amount / 100,
              entry_date: entryDate ?? entry.entry_date,
              note: input.note === undefined ? entry.note : input.note,
              person_id: personId ?? entry.person_id,
              direction: entry.direction,
            },
            summary: "Replace the booked row. One write, not a second line.",
          };
        },
      });

  const propose_delete_entry = viewer
    ? null
    : tool({
        description:
          "Stage deleting an already booked Activity row (duplicate or catch-up). User taps Confirm.",
        inputSchema: z.object({
          entry_id: z.string().uuid(),
        }),
        execute: async (input) => {
          const entry = await loadScopedEntry(input.entry_id);
          return {
            proposalId: crypto.randomUUID(),
            kind: "delete_entry" as const,
            entry_id: entry.id,
            pot_id: entry.pot_id,
            before: {
              amount: entry.amount,
              entry_date: entry.entry_date,
              note: entry.note,
              person_id: entry.person_id,
              direction: entry.direction,
              is_transfer: Boolean(entry.transfer_group),
            },
            summary: "Remove this booked row.",
          };
        },
      });

  const propose_edit_repeat = viewer
    ? null
    : tool({
        description:
          "Stage an edit of a live repeat: amount, next date, frequency, pause, person, note. Does not rewrite booked history. User taps Confirm.",
        inputSchema: z.object({
          rule_id: z.string().uuid(),
          amount: z.number().gt(0).optional(),
          next_date: isoDate.optional(),
          relative: relative.optional(),
          frequency: z.enum(["weekly", "fortnightly", "monthly", "quarterly", "yearly"]).optional(),
          paused: z.boolean().optional(),
          person_id: z.string().uuid().optional(),
          note: z.string().max(200).nullable().optional(),
        }),
        execute: async (input) => {
          const rule = await loadScopedRule(input.rule_id);
          const nextDate =
            input.relative || input.next_date
              ? resolveDate({ entry_date: input.next_date, relative: input.relative })
              : undefined;
          const amountMinor = input.amount !== undefined ? toMinorUnits(input.amount) : undefined;
          return {
            proposalId: crypto.randomUUID(),
            kind: "edit_repeat" as const,
            rule_id: rule.id,
            pot_id: rule.pot_id,
            before: {
              amount: rule.amount,
              next_date: rule.next_date,
              frequency: rule.frequency,
              paused: rule.paused,
              person_id: rule.person_id,
              note: rule.note,
              direction: rule.direction,
            },
            after: {
              amount: amountMinor ?? rule.amount,
              amount_major: amountMinor !== undefined ? input.amount : rule.amount / 100,
              next_date: nextDate ?? rule.next_date,
              frequency: input.frequency ?? rule.frequency,
              paused: input.paused ?? rule.paused,
              person_id: input.person_id ?? rule.person_id,
              note: input.note === undefined ? rule.note : input.note,
              direction: rule.direction,
            },
            summary: "Update the live repeat. Booked rows stay as they were.",
          };
        },
      });

  const propose_create_repeat = viewer
    ? null
    : tool({
        description: "Stage a new weekly/fortnightly/monthly repeat. Does not write until Confirm.",
        inputSchema: z.object({
          direction: z.enum(["in", "out"]),
          amount: z.number().gt(0),
          entry_date: isoDate.optional(),
          relative: relative.optional(),
          frequency: z.enum(["weekly", "fortnightly", "monthly", "quarterly", "yearly"]),
          person_id: z.string().uuid().optional(),
          person_name: z.string().max(100).optional(),
          note: z.string().max(200).optional(),
          end_date: isoDate.optional(),
          target_pot_id: z.string().uuid().optional(),
        }),
        execute: async (input) => {
          const entryDate = resolveDate({
            entry_date: input.entry_date,
            relative: input.relative,
          });
          let personId = input.person_id ?? null;
          if (!personId && input.person_name) {
            const people = await listPeopleRows(ctx);
            const needle = input.person_name.trim().toLowerCase();
            const hits = people.filter((p) => p.name.toLowerCase() === needle);
            if (hits.length === 1) personId = hits[0]!.id;
          }
          const potId = input.target_pot_id ?? ctx.scope.id;
          if (!ctx.subtreeIds.has(potId)) throw new Error("That jar isn't in scope.");
          return {
            proposalId: crypto.randomUUID(),
            kind: "create_repeat" as const,
            pot_id: potId,
            direction: input.direction,
            amount_major: input.amount,
            amount_minor: toMinorUnits(input.amount),
            entry_date: entryDate,
            frequency: input.frequency,
            person_id: personId,
            note: input.note ?? null,
            end_date: input.end_date ?? null,
            needs_person: !personId,
            summary: "Set up a new repeat.",
          };
        },
      });

  const propose_cancel_repeat = viewer
    ? null
    : tool({
        description: "Stage cancelling a live repeat. Booked history stays. User taps Confirm.",
        inputSchema: z.object({
          rule_id: z.string().uuid(),
        }),
        execute: async (input) => {
          const rule = await loadScopedRule(input.rule_id);
          return {
            proposalId: crypto.randomUUID(),
            kind: "cancel_repeat" as const,
            rule_id: rule.id,
            pot_id: rule.pot_id,
            before: {
              amount: rule.amount,
              next_date: rule.next_date,
              frequency: rule.frequency,
              note: rule.note,
              direction: rule.direction,
            },
            summary: "Stop this repeat. Booked rows stay.",
          };
        },
      });

  const propose_allocation = canAllocate
    ? tool({
        description:
          "Stage a move of money from the open jar into a direct child. Does not write the ledger. The house total stays the same. User must tap Confirm.",
        inputSchema: z.object({
          to_pot_id: z.string().uuid().optional(),
          to_pot_name: z.string().max(100).optional(),
          amount: z.number().gt(0),
          entry_date: isoDate.optional(),
          relative: relative.optional(),
          note: z.string().max(200).optional(),
        }),
        execute: async (input) => {
          const amountMinor = toMinorUnits(input.amount);
          if (amountMinor <= 0) throw new Error("Amount must be greater than zero.");
          const children = ctx.tree.filter((p) => p.parent_pot_id === ctx.scope.id);
          let child = input.to_pot_id ? children.find((p) => p.id === input.to_pot_id) : undefined;
          if (!child && input.to_pot_name) {
            const needle = input.to_pot_name.trim().toLowerCase();
            const hits = children.filter((p) => p.name.toLowerCase() === needle);
            if (hits.length === 1) child = hits[0];
          }
          if (!child) throw new Error("That jar isn't inside this one");
          const entryDate = resolveDate({
            entry_date: input.entry_date,
            relative: input.relative,
          });
          return {
            proposalId: crypto.randomUUID(),
            kind: "allocate" as const,
            to_pot_id: child.id,
            to_pot_name: child.name,
            amount_major: input.amount,
            amount_minor: amountMinor,
            entry_date: entryDate,
            note: input.note ?? null,
          };
        },
      })
    : null;

  return {
    query_ledger,
    query_facts,
    get_totals,
    list_people,
    list_sub_jars,
    list_upcoming,
    search_documents,
    get_source_status,
    ...(propose_entries ? { propose_entries } : {}),
    ...(propose_allocation ? { propose_allocation } : {}),
    ...(propose_edit_entry ? { propose_edit_entry } : {}),
    ...(propose_delete_entry ? { propose_delete_entry } : {}),
    ...(propose_edit_repeat ? { propose_edit_repeat } : {}),
    ...(propose_create_repeat ? { propose_create_repeat } : {}),
    ...(propose_cancel_repeat ? { propose_cancel_repeat } : {}),
  };
}
