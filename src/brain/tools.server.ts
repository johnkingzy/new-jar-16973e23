import { tool } from "ai";
import { z } from "zod";
import { getDb } from "@/lib/cf-env.server";
import {
  mapEntry,
  mapPerson,
  mapRecurring,
  placeholders,
  toBool,
  type RawRow,
} from "@/db/mappers";
import { summariseUpcoming, todayISO } from "@/lib/jar-format";
import { collectSubtreeIds, computeJarTotals, toMinorUnits } from "@/lib/jar-totals";
import { buildUpcoming, type UpcomingRule } from "@/lib/jar-upcoming";
import { applyDueRecurring, type Entry } from "@/lib/pots.server";
import { isRecurrenceFrequency, type RecurrenceFrequency } from "@/lib/recurrence";
import type { BrainContext } from "./access.server";
import { matchPerson } from "./match-person";
import {
  allocateProposalSchema,
  cancelRepeatProposalSchema,
  createRepeatProposalSchema,
  deleteEntryProposalSchema,
  editEntryProposalSchema,
  editRepeatProposalSchema,
  entriesProposalSchema,
} from "./proposal-schema";
import { searchDocuments, wrapSearchMatches } from "./collections.server";
import { assertEntryDate, isWeekendIso, resolveRelativeDate, type RelativeDate } from "./dates";
import { insertChatFact } from "./facts.server";
import { enqueueIndexJob } from "./ingest.server";
import { assertRateLimit } from "./rate-limit.server";
import { toUpcomingToolItem } from "./upcoming-tool";
import { recordUsage } from "./usage.server";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const relative = z.enum(["today", "yesterday", "last_friday", "this_friday", "last_week_start"]);

function ruleFrequency(value: string): RecurrenceFrequency {
  return isRecurrenceFrequency(value) ? value : "monthly";
}

async function loadSubtreeEntries(
  ctx: BrainContext,
  potId?: string | undefined,
  opts?: { date_from?: string | undefined; date_to?: string | undefined } | undefined,
): Promise<Entry[]> {
  const tz = ctx.settings?.timezone ?? "UTC";
  await applyDueRecurring(ctx.resolved.pot.id, ctx.linkTreeIds, tz);
  const scopeId = potId ?? ctx.scope.id;
  if (!ctx.subtreeIds.has(scopeId)) throw new Error("That jar isn't in scope.");
  const ids = [...ctx.subtreeIds];
  const db = await getDb();
  const where: string[] = [
    `e.pot_id IN (${placeholders(ids.length)})`,
    `e.deleted_at IS NULL`,
    `COALESCE(es.state, 'posted') NOT IN ('void', 'matched')`,
  ];
  const params: unknown[] = [...ids];
  if (opts?.date_from) {
    where.push(`e.entry_date >= ?`);
    params.push(opts.date_from);
  }
  if (opts?.date_to) {
    where.push(`e.entry_date <= ?`);
    params.push(opts.date_to);
  }
  const res = await db
    .prepare(
      `SELECT e.* FROM entries e
       LEFT JOIN entry_states es ON es.entry_id = e.id
       WHERE ${where.join(" AND ")}
       ORDER BY e.entry_date DESC, e.created_at DESC`,
    )
    .bind(...params)
    .all<RawRow>();
  return (res.results ?? []).map(mapEntry) as Entry[];
}

export async function listPeopleRows(
  ctx: BrainContext,
  opts: { includeArchived?: boolean } = {},
): Promise<Array<{ id: string; name: string; archived: boolean; pot_id: string }>> {
  const db = await getDb();
  const ph = placeholders(ctx.linkTreeIds.length);
  const archivedFilter = opts.includeArchived ? "" : " AND archived = 0";

  const [peopleRes, entryPeopleRes, recurringPeopleRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, archived, pot_id FROM people
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL${archivedFilter}
         ORDER BY name`,
      )
      .bind(...ctx.linkTreeIds)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT DISTINCT p.id, p.name, p.archived, p.pot_id
         FROM entries e
         JOIN people p ON p.id = e.person_id
         WHERE e.pot_id IN (${ph})
           AND e.deleted_at IS NULL
           AND e.person_id IS NOT NULL
           AND p.deleted_at IS NULL`,
      )
      .bind(...ctx.linkTreeIds)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT DISTINCT p.id, p.name, p.archived, p.pot_id
         FROM recurring_entries r
         JOIN people p ON p.id = r.person_id
         WHERE r.pot_id IN (${ph})
           AND r.deleted_at IS NULL
           AND r.person_id IS NOT NULL
           AND p.deleted_at IS NULL`,
      )
      .bind(...ctx.linkTreeIds)
      .all<RawRow>(),
  ]);

  const rows = (peopleRes.results ?? []).map((r) => {
    const p = mapPerson(r);
    return { id: p.id, name: p.name, archived: p.archived, pot_id: p.pot_id };
  });
  const byId = new Map(rows.map((p) => [p.id, p]));

  for (const r of [...(entryPeopleRes.results ?? []), ...(recurringPeopleRes.results ?? [])]) {
    const p = mapPerson(r);
    if (!opts.includeArchived && p.archived) continue;
    if (!byId.has(p.id)) {
      byId.set(p.id, { id: p.id, name: p.name, archived: p.archived, pot_id: p.pot_id });
    }
  }

  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function resolveDate(
  input: {
    entry_date?: string | undefined;
    relative?: RelativeDate | undefined;
  },
  today: string,
): string {
  if (input.relative) return resolveRelativeDate(input.relative, today);
  if (input.entry_date) return assertEntryDate(input.entry_date, today);
  throw new Error("Need a date or a relative word (today, Friday, last week).");
}

export function buildJarTools(ctx: BrainContext) {
  const viewer = ctx.resolved.link.role === "viewer";
  const canAllocate = ctx.resolved.link.role === "owner" || ctx.resolved.link.role === "editor";
  const tz = ctx.settings?.timezone ?? "UTC";
  const personRequired = ctx.settings?.person_required ?? true;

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
      const today = todayISO(tz);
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
      const brainIds = ctx.subtreeBrainIds;
      if (brainIds.length === 0) {
        return { rows: [], sql_sum_in: 0, sql_sum_out: 0, truncated: false };
      }
      const db = await getDb();
      const where: string[] = [`brain_id IN (${placeholders(brainIds.length)})`];
      const params: unknown[] = [...brainIds];
      const status = input.status ?? "pending";
      if (status === "pending") {
        where.push(`status IN ('pending', 'booking')`);
      } else if (status !== "any") {
        where.push(`status = ?`);
        params.push(status);
      }
      if (input.direction) {
        where.push(`direction = ?`);
        params.push(input.direction);
      }
      if (input.date_from) {
        where.push(`entry_date >= ?`);
        params.push(input.date_from);
      }
      if (input.date_to) {
        where.push(`entry_date <= ?`);
        params.push(input.date_to);
      }
      if (input.amount_min) {
        where.push(`amount >= ?`);
        params.push(input.amount_min);
      }
      if (input.amount_max) {
        where.push(`amount <= ?`);
        params.push(input.amount_max);
      }
      const res = await db
        .prepare(
          `SELECT id, direction, amount, entry_date, merchant, note, person_id, target_pot_id, status
           FROM brain_facts
           WHERE ${where.join(" AND ")}
           ORDER BY entry_date DESC`,
        )
        .bind(...params)
        .all<{
          id: string;
          direction: "in" | "out";
          amount: number;
          entry_date: string;
          merchant: string | null;
          note: string | null;
          person_id: string | null;
          target_pot_id: string;
          status: string;
        }>();
      let matched = res.results ?? [];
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
      const today = todayISO(tz);
      const { own, totals } = computeJarTotals(scopeId, effective, entries, today);
      return { own, totals, as_of: today };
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
      const today = todayISO(tz);
      const entries = await loadSubtreeEntries(ctx);
      const db = await getDb();
      const subIds = [...ctx.subtreeIds];
      const recRes = await db
        .prepare(
          `SELECT * FROM recurring_entries
           WHERE pot_id IN (${placeholders(subIds.length)}) AND deleted_at IS NULL`,
        )
        .bind(...subIds)
        .all<RawRow>();
      const recurringRows = (recRes.results ?? []).map(mapRecurring);
      const rules: UpcomingRule[] = (recurringRows ?? []).map((row) => ({
        id: row.id,
        pot_id: row.pot_id,
        direction: row.direction,
        amount: row.amount,
        person_id: row.person_id,
        note: row.note,
        frequency: ruleFrequency(row.frequency),
        next_date: row.next_date,
        end_date: row.end_date,
        paused: row.paused,
      }));
      const upcoming = buildUpcoming({
        entries,
        rules,
        scopeId: ctx.scope.id,
        subtreeIds: ctx.subtreeIds,
        nameById: new Map(ctx.tree.map((node) => [node.id, node.name])),
        today,
      });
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
      const brainIds = ctx.subtreeBrainIds.length ? ctx.subtreeBrainIds : [ctx.brain.id];
      const db = await getDb();
      const ph = placeholders(brainIds.length);
      const brainsRes = await db
        .prepare(`SELECT id, xai_collection_id FROM jar_brains WHERE id IN (${ph})`)
        .bind(...brainIds)
        .all<{ id: string; xai_collection_id: string | null }>();
      const brains = brainsRes.results ?? [];

      const sourcesRes = input.source_id
        ? await db
            .prepare(
              `SELECT id, filename, mime, index_status, xai_file_id, brain_id
               FROM brain_sources
               WHERE brain_id IN (${ph}) AND id = ?`,
            )
            .bind(...brainIds, input.source_id)
            .all<{
              id: string;
              filename: string;
              mime: string;
              index_status: string;
              xai_file_id: string | null;
              brain_id: string;
            }>()
        : await db
            .prepare(
              `SELECT id, filename, mime, index_status, xai_file_id, brain_id
               FROM brain_sources
               WHERE brain_id IN (${ph})`,
            )
            .bind(...brainIds)
            .all<{
              id: string;
              filename: string;
              mime: string;
              index_status: string;
              xai_file_id: string | null;
              brain_id: string;
            }>();
      const rows = sourcesRes.results ?? [];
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
      const brainIds = ctx.subtreeBrainIds.length ? ctx.subtreeBrainIds : [ctx.brain.id];
      const db = await getDb();
      const data = await db
        .prepare(
          `SELECT id, filename, status, index_status, fact_count, truncated, error
           FROM brain_sources
           WHERE id = ? AND brain_id IN (${placeholders(brainIds.length)})
           LIMIT 1`,
        )
        .bind(input.source_id, ...brainIds)
        .first<RawRow>();
      if (!data) return { error: "not_found" as const };
      return {
        id: String(data["id"]),
        filename: String(data["filename"]),
        status: String(data["status"]),
        index_status: String(data["index_status"]),
        fact_count: Number(data["fact_count"]),
        truncated: toBool(data["truncated"]),
        error: (data["error"] as string | null) ?? null,
      };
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
            const brainIds = ctx.subtreeBrainIds.length ? ctx.subtreeBrainIds : [ctx.brain.id];
            const db = await getDb();
            const res = await db
              .prepare(
                `SELECT id, person_id, target_pot_id, amount, entry_date, direction, note, merchant
                 FROM brain_facts
                 WHERE brain_id IN (${placeholders(brainIds.length)})
                   AND id IN (${placeholders(input.fact_ids.length)})`,
              )
              .bind(...brainIds, ...input.fact_ids)
              .all<{
                id: string;
                person_id: string | null;
                target_pot_id: string;
                amount: number;
                entry_date: string;
                direction: "in" | "out";
                note: string | null;
                merchant: string | null;
              }>();
            for (const row of res.results ?? []) {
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
            const entryDate = resolveDate(
              {
                entry_date: input.new_entry.entry_date,
                relative: input.new_entry.relative,
              },
              todayISO(tz),
            );
            let personId = input.new_entry.person_id ?? input.person_id ?? null;
            if (!personId && input.new_entry.person_name) {
              const people = await listPeopleRows(ctx);
              personId = matchPerson(people, input.new_entry.person_name)?.id ?? null;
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
          }

          const needs_person =
            (personRequired || ctx.resolved.link.role === "scoped_editor") &&
            facts.some((fact) => {
              const overlay = overlays[fact.id];
              return !(overlay?.personId ?? fact.person_id);
            });

          return entriesProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "entries",
            facts,
            overlays,
            needs_person,
          });
        },
      });

  function assertPersonAllowed(personId: string | null) {
    if (ctx.resolved.link.role !== "scoped_editor") return;
    if (!personId || !ctx.resolved.link.allowed_person_ids.includes(personId)) {
      throw new Error("Not allowed for this person");
    }
  }

  async function loadScopedEntry(entryId: string) {
    const db = await getDb();
    const raw = await db
      .prepare(`SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(entryId)
      .first<RawRow>();
    const data = raw ? mapEntry(raw) : null;
    if (!data || !ctx.subtreeIds.has(data.pot_id)) {
      throw new Error("That row isn't in this jar.");
    }
    assertPersonAllowed(data.person_id);
    return data as Entry;
  }

  async function loadScopedRule(ruleId: string) {
    const db = await getDb();
    const raw = await db
      .prepare(`SELECT * FROM recurring_entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(ruleId)
      .first<RawRow>();
    const data = raw ? mapRecurring(raw) : null;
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
            personId = matchPerson(await listPeopleRows(ctx), input.person_name)?.id ?? null;
          }
          const entryDate =
            input.relative || input.entry_date
              ? resolveDate(
                  { entry_date: input.entry_date, relative: input.relative },
                  todayISO(tz),
                )
              : undefined;
          const amountMinor = input.amount !== undefined ? toMinorUnits(input.amount) : undefined;
          return editEntryProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "edit_entry",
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
          });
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
          return deleteEntryProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "delete_entry",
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
          });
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
              ? resolveDate(
                  { entry_date: input.next_date, relative: input.relative },
                  todayISO(tz),
                )
              : undefined;
          const amountMinor = input.amount !== undefined ? toMinorUnits(input.amount) : undefined;
          const frequency = ruleFrequency(rule.frequency);
          return editRepeatProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "edit_repeat",
            rule_id: rule.id,
            pot_id: rule.pot_id,
            before: {
              amount: rule.amount,
              next_date: rule.next_date,
              frequency,
              paused: rule.paused,
              person_id: rule.person_id,
              note: rule.note,
              direction: rule.direction,
            },
            after: {
              amount: amountMinor ?? rule.amount,
              amount_major: amountMinor !== undefined ? input.amount : rule.amount / 100,
              next_date: nextDate ?? rule.next_date,
              frequency: input.frequency ?? frequency,
              paused: input.paused ?? rule.paused,
              person_id: input.person_id ?? rule.person_id,
              note: input.note === undefined ? rule.note : input.note,
              direction: rule.direction,
            },
            summary: "Update the live repeat. Booked rows stay as they were.",
          });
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
          const entryDate = resolveDate(
            {
              entry_date: input.entry_date,
              relative: input.relative,
            },
            todayISO(tz),
          );
          let personId = input.person_id ?? null;
          if (!personId && input.person_name) {
            personId = matchPerson(await listPeopleRows(ctx), input.person_name)?.id ?? null;
          }
          const potId = input.target_pot_id ?? ctx.scope.id;
          if (!ctx.subtreeIds.has(potId)) throw new Error("That jar isn't in scope.");
          return createRepeatProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "create_repeat",
            pot_id: potId,
            direction: input.direction,
            amount_major: input.amount,
            amount_minor: toMinorUnits(input.amount),
            entry_date: entryDate,
            frequency: input.frequency,
            person_id: personId,
            note: input.note ?? null,
            end_date: input.end_date ?? null,
            needs_person:
              (personRequired || ctx.resolved.link.role === "scoped_editor") && !personId,
            summary: "Set up a new repeat.",
          });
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
          return cancelRepeatProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "cancel_repeat",
            rule_id: rule.id,
            pot_id: rule.pot_id,
            before: {
              amount: rule.amount,
              next_date: rule.next_date,
              frequency: ruleFrequency(rule.frequency),
              note: rule.note,
              direction: rule.direction,
            },
            summary: "Stop this repeat. Booked rows stay.",
          });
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
          const entryDate = resolveDate(
            {
              entry_date: input.entry_date,
              relative: input.relative,
            },
            todayISO(tz),
          );
          return allocateProposalSchema.parse({
            proposalId: crypto.randomUUID(),
            kind: "allocate",
            to_pot_id: child.id,
            to_pot_name: child.name,
            amount_major: input.amount,
            amount_minor: amountMinor,
            entry_date: entryDate,
            note: input.note ?? null,
          });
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
