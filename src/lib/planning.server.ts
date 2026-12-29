import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import {
  fromBool,
  mapAllocation,
  mapEntry,
  mapFundingPeriod,
  mapPotPlan,
  placeholders,
  type RawRow,
} from "@/db/mappers";
import type {
  AllocationRow,
  AuditSource,
  CarryRule,
  FundingPeriodRow,
  FundingPeriodStatus,
  PlanningCadence,
  PotPlanRow,
} from "@/db/types";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { todayISO } from "./jar-format";
import {
  advancePeriodDate,
  buildFillSuggestions,
  computeCarryOut,
  computePeriodSummary,
  computePlanStatus,
  computePotLeft,
  computeTargetAllocation,
  type PeriodSummary,
  type PotPlanStatus,
} from "./jar-planning";
import { getJarSettings } from "./jar-settings.server";
import { loadSubtree, resolveLink } from "./pot-scope.server";

export interface PotPlanViewRow {
  potId: string;
  potName: string;
  plan: PotPlanRow | null;
  carriedInCents: number;
  plannedCents: number;
  allocatedCents: number;
  spentPostedCents: number;
  spentPendingCents: number;
  movedInCents: number;
  movedOutCents: number;
  leftCents: number;
  status: PotPlanStatus;
  reason: string | null;
}

export interface PlanningData {
  enabled: boolean;
  periodLabel: string;
  timezone: string;
  today: string;
  periods: FundingPeriodRow[];
  activePeriod: FundingPeriodRow | null;
  rows: PotPlanViewRow[];
  summary: PeriodSummary | null;
}

/**
 * Computes spend/moves for each pot during the active period window:
 * `[activePeriod.period_date, nextPeriodDate)` (or up to `today` / all entries from `period_date` onward).
 */
function aggregatePotPeriodActivity(
  entries: ReturnType<typeof mapEntry>[],
  periodStart: string,
  periodEndExclusive: string | null,
  today: string,
) {
  const spentPosted = new Map<string, number>();
  const movedOut = new Map<string, number>();
  const movedIn = new Map<string, number>();

  for (const e of entries) {
    if (e.entry_date < periodStart) continue;
    if (e.entry_date > today) continue;
    if (periodEndExclusive && e.entry_date >= periodEndExclusive) continue;

    if (e.transfer_pot_id) {
      if (e.direction === "out") {
        movedOut.set(e.pot_id, (movedOut.get(e.pot_id) ?? 0) + e.amount);
      } else {
        movedIn.set(e.pot_id, (movedIn.get(e.pot_id) ?? 0) + e.amount);
      }
    } else if (e.direction === "out") {
      spentPosted.set(e.pot_id, (spentPosted.get(e.pot_id) ?? 0) + e.amount);
    } else {
      // Non-transfer inflows (e.g. refunds or direct deposits) restore pot left.
      movedIn.set(e.pot_id, (movedIn.get(e.pot_id) ?? 0) + e.amount);
    }
  }

  return { spentPosted, movedOut, movedIn };
}

export async function getPlanningData(
  token: string,
  periodId?: string | undefined,
): Promise<PlanningData> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");

  const settings = await getJarSettings(resolved.pot.id);
  const today = todayISO(settings.timezone);

  if (!settings.planning_enabled) {
    return {
      enabled: false,
      periodLabel: settings.period_label,
      timezone: settings.timezone,
      today,
      periods: [],
      activePeriod: null,
      rows: [],
      summary: null,
    };
  }

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const subJars = tree.filter((p) => p.id !== resolved.pot.id);
  const potIds = tree.map((p) => p.id);
  const ph = placeholders(potIds.length);

  const [plansRes, periodsRes, entriesRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM pot_plans WHERE pot_id IN (${ph})`)
      .bind(...potIds)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM funding_periods
         WHERE root_pot_id = ? AND deleted_at IS NULL
         ORDER BY period_date DESC, created_at DESC`,
      )
      .bind(resolved.pot.id)
      .all<RawRow>(),
    db
      .prepare(`SELECT * FROM entries WHERE pot_id IN (${ph}) AND deleted_at IS NULL`)
      .bind(...potIds)
      .all<RawRow>(),
  ]);

  const plansByPot = new Map<string, PotPlanRow>();
  for (const row of plansRes.results ?? []) {
    const plan = mapPotPlan(row);
    plansByPot.set(plan.pot_id, plan);
  }

  const periods = (periodsRes.results ?? []).map(mapFundingPeriod);
  const activePeriod =
    (periodId ? periods.find((p) => p.id === periodId) : undefined) ?? periods[0] ?? null;

  let allocsByPot = new Map<string, AllocationRow>();
  if (activePeriod) {
    const allocsRes = await db
      .prepare(`SELECT * FROM allocations WHERE period_id = ?`)
      .bind(activePeriod.id)
      .all<RawRow>();
    for (const row of allocsRes.results ?? []) {
      const alloc = mapAllocation(row);
      allocsByPot.set(alloc.pot_id, alloc);
    }
  }

  // Find the next newer period's date (if any) to bound spend for historical periods.
  let nextPeriodDate: string | null = null;
  if (activePeriod) {
    const newer = periods
      .filter((p) => p.period_date > activePeriod.period_date)
      .sort((a, b) => a.period_date.localeCompare(b.period_date));
    nextPeriodDate = newer[0]?.period_date ?? null;
  }

  const entries = (entriesRes.results ?? []).map(mapEntry);
  const activity = activePeriod
    ? aggregatePotPeriodActivity(entries, activePeriod.period_date, nextPeriodDate, today)
    : {
        spentPosted: new Map<string, number>(),
        movedOut: new Map<string, number>(),
        movedIn: new Map<string, number>(),
      };

  const targetPots = subJars.length > 0 ? subJars : tree;
  const rows: PotPlanViewRow[] = targetPots
    .map((pot) => {
      const plan = plansByPot.get(pot.id) ?? null;
      const alloc = allocsByPot.get(pot.id) ?? null;
      const carriedInCents = alloc?.carried_in_cents ?? 0;
      const plannedCents = alloc?.planned_cents ?? plan?.planned_cents ?? 0;
      const allocatedCents = alloc?.allocated_cents ?? 0;
      const spentPostedCents = activity.spentPosted.get(pot.id) ?? 0;
      const spentPendingCents = 0; // Populated in Phase 4
      const movedOutCents = activity.movedOut.get(pot.id) ?? 0;
      const movedInCents = activity.movedIn.get(pot.id) ?? 0;

      const leftCents = computePotLeft({
        carriedInCents,
        allocatedCents,
        spentPostedCents,
        spentPendingCents,
        countPending: plan?.count_pending ?? true,
        movedOutCents,
        movedInCents,
      });

      const status = computePlanStatus({ leftCents, allocatedCents, plannedCents });

      return {
        potId: pot.id,
        potName: pot.name,
        plan,
        carriedInCents,
        plannedCents,
        allocatedCents,
        spentPostedCents,
        spentPendingCents,
        movedInCents,
        movedOutCents,
        leftCents,
        status,
        reason: alloc?.reason ?? null,
      };
    })
    .sort((a, b) => (a.plan?.fill_priority ?? 100) - (b.plan?.fill_priority ?? 100));

  const summary = activePeriod
    ? computePeriodSummary(
        activePeriod.actual_cents ?? activePeriod.expected_cents,
        rows.map((r) => ({
          plannedCents: r.plannedCents,
          allocatedCents: r.allocatedCents,
          carriedInCents: r.carriedInCents,
        })),
      )
    : null;

  return {
    enabled: true,
    periodLabel: settings.period_label,
    timezone: settings.timezone,
    today,
    periods,
    activePeriod,
    rows,
    summary,
  };
}

export async function upsertPotPlan(
  token: string,
  input: {
    potId: string;
    plannedCents: number;
    carryRule?: CarryRule | undefined;
    carryCapCents?: number | null | undefined;
    fillPriority?: number | undefined;
    countPending?: boolean | undefined;
    dueItemsEnabled?: boolean | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<PotPlanRow> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can change pot plans");
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");

  const tree = await loadSubtree(resolved.pot.id);
  if (!tree.some((p) => p.id === input.potId)) {
    throw new Error("That jar isn't part of this link");
  }

  const db = await getDb();
  const existingRaw = await db
    .prepare(`SELECT * FROM pot_plans WHERE pot_id = ? LIMIT 1`)
    .bind(input.potId)
    .first<RawRow>();
  const before = existingRaw ? mapPotPlan(existingRaw) : null;

  const carryRule = input.carryRule ?? before?.carry_rule ?? "add_on_top";
  const carryCapCents =
    input.carryCapCents === undefined ? (before?.carry_cap_cents ?? null) : input.carryCapCents;
  const fillPriority = input.fillPriority ?? before?.fill_priority ?? 100;
  const countPending = input.countPending ?? before?.count_pending ?? true;
  const dueItemsEnabled = input.dueItemsEnabled ?? before?.due_items_enabled ?? false;
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  await db.batch([
    db
      .prepare(
        `INSERT INTO pot_plans (
           pot_id, planned_cents, carry_rule, carry_cap_cents,
           fill_priority, count_pending, due_items_enabled, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(pot_id) DO UPDATE SET
           planned_cents = excluded.planned_cents,
           carry_rule = excluded.carry_rule,
           carry_cap_cents = excluded.carry_cap_cents,
           fill_priority = excluded.fill_priority,
           count_pending = excluded.count_pending,
           due_items_enabled = excluded.due_items_enabled,
           updated_at = excluded.updated_at`,
      )
      .bind(
        input.potId,
        input.plannedCents,
        carryRule,
        carryCapCents,
        fillPriority,
        fromBool(countPending),
        fromBool(dueItemsEnabled),
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: before ? "update" : "create",
      entity: "pot_plan",
      entityId: input.potId,
      before,
      after: {
        pot_id: input.potId,
        planned_cents: input.plannedCents,
        carry_rule: carryRule,
        carry_cap_cents: carryCapCents,
        fill_priority: fillPriority,
        count_pending: countPending,
        due_items_enabled: dueItemsEnabled,
      },
    }),
  ]);

  const saved = await db
    .prepare(`SELECT * FROM pot_plans WHERE pot_id = ? LIMIT 1`)
    .bind(input.potId)
    .first<RawRow>();
  if (!saved) throw new Error("Failed to save pot plan");
  return mapPotPlan(saved);
}

export async function createFundingPeriod(
  token: string,
  input: {
    periodDate: string;
    expectedCents: number;
    actualCents?: number | null | undefined;
    cadence?: PlanningCadence | undefined;
    label?: string | null | undefined;
    status?: FundingPeriodStatus | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<FundingPeriodRow> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to create funding periods");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");
  if (input.status === "closed") {
    throw new Error("Periods can only be closed via closeFundingPeriod");
  }

  const db = await getDb();
  const id = crypto.randomUUID();
  const cadence = input.cadence ?? "monthly";
  const status: FundingPeriodStatus =
    input.status ?? (input.actualCents != null ? "received" : "planned");
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  await db.batch([
    db
      .prepare(
        `INSERT INTO funding_periods (id, root_pot_id, period_date, expected_cents, actual_cents, cadence, label, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        resolved.pot.id,
        input.periodDate,
        input.expectedCents,
        input.actualCents ?? null,
        cadence,
        input.label ?? null,
        status,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "funding_period",
      entityId: id,
      after: {
        period_date: input.periodDate,
        expected_cents: input.expectedCents,
        actual_cents: input.actualCents ?? null,
        cadence,
        label: input.label ?? null,
        status,
      },
    }),
  ]);

  const saved = await db
    .prepare(`SELECT * FROM funding_periods WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<RawRow>();
  if (!saved) throw new Error("Failed to create funding period");
  return mapFundingPeriod(saved);
}

export async function allocateFundingPeriod(
  token: string,
  input: {
    periodId: string;
    actualCents?: number | null | undefined;
    status?: FundingPeriodStatus | undefined;
    lines: Array<{
      potId: string;
      plannedCents: number;
      allocatedCents: number;
      carriedInCents?: number | undefined;
      reason?: string | null | undefined;
    }>;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to allocate funding periods");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");
  if (input.status === "closed") {
    throw new Error("Only owners can close a funding period");
  }

  const db = await getDb();
  const periodRaw = await db
    .prepare(
      `SELECT * FROM funding_periods
       WHERE id = ? AND root_pot_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(input.periodId, resolved.pot.id)
    .first<RawRow>();
  if (!periodRaw) throw new Error("Funding period not found");
  const period = mapFundingPeriod(periodRaw);
  if (period.status === "closed") {
    throw new Error("This period is already closed");
  }

  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = new Set(tree.map((p) => p.id));
  for (const line of input.lines) {
    if (!treeIds.has(line.potId)) throw new Error("One of those jars isn't part of this link");
  }

  const existingRes = await db
    .prepare(`SELECT * FROM allocations WHERE period_id = ?`)
    .bind(period.id)
    .all<RawRow>();
  const existingByPot = new Map<string, AllocationRow>();
  for (const row of existingRes.results ?? []) {
    const a = mapAllocation(row);
    existingByPot.set(a.pot_id, a);
  }

  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);
  const stmts: D1PreparedStatement[] = [];

  if (input.actualCents !== undefined || input.status !== undefined) {
    const nextActual = input.actualCents === undefined ? period.actual_cents : input.actualCents;
    const nextStatus = input.status ?? (nextActual != null ? "received" : period.status);
    stmts.push(
      db
        .prepare(`UPDATE funding_periods SET actual_cents = ?, status = ? WHERE id = ?`)
        .bind(nextActual, nextStatus, period.id),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "funding_period",
        entityId: period.id,
        before: { actual_cents: period.actual_cents, status: period.status },
        after: { actual_cents: nextActual, status: nextStatus },
      }),
    );
  }

  for (const line of input.lines) {
    const prev = existingByPot.get(line.potId);
    const carriedIn = line.carriedInCents ?? prev?.carried_in_cents ?? 0;
    stmts.push(
      db
        .prepare(
          `INSERT INTO allocations (id, period_id, pot_id, planned_cents, allocated_cents, carried_in_cents, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(period_id, pot_id) DO UPDATE SET
             planned_cents = excluded.planned_cents,
             allocated_cents = excluded.allocated_cents,
             carried_in_cents = excluded.carried_in_cents,
             reason = excluded.reason`,
        )
        .bind(
          prev?.id ?? crypto.randomUUID(),
          period.id,
          line.potId,
          line.plannedCents,
          line.allocatedCents,
          carriedIn,
          line.reason ?? null,
        ),
    );
  }

  stmts.push(
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "allocation",
      entityId: period.id,
      before: [...existingByPot.values()],
      after: input.lines,
    }),
  );

  await db.batch(stmts);
  return { ok: true };
}

export async function fillPeriodFromPlans(
  token: string,
  periodId: string,
  auditSource?: AuditSource,
): Promise<{ ok: true; shortfallCents: number }> {
  const data = await getPlanningData(token, periodId);
  if (!data.enabled || !data.activePeriod || data.activePeriod.id !== periodId) {
    throw new Error("Funding period not found");
  }
  const available = data.activePeriod.actual_cents ?? data.activePeriod.expected_cents;
  const { suggestions, shortfallCents } = buildFillSuggestions(
    data.rows.map((r) => ({
      potId: r.potId,
      plannedCents: r.plan?.planned_cents ?? r.plannedCents,
      carriedInCents: r.carriedInCents,
      carryRule: r.plan?.carry_rule ?? "add_on_top",
      fillPriority: r.plan?.fill_priority ?? 100,
    })),
    available,
  );

  await allocateFundingPeriod(token, {
    periodId: data.activePeriod.id,
    lines: suggestions.map((s) => ({
      potId: s.potId,
      plannedCents: s.plannedCents,
      allocatedCents: s.suggestedCents,
      carriedInCents: s.carriedInCents,
      reason: s.shortfallCents > 0 ? "Filled in priority order (shortfall)" : null,
    })),
    auditSource,
  });

  return { ok: true, shortfallCents };
}

export async function closeFundingPeriod(
  token: string,
  periodId: string,
  options?: { openNext?: boolean | undefined; nextPeriodDate?: string | undefined; auditSource?: AuditSource | undefined },
): Promise<{ ok: true; nextPeriodId: string | null }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can close a funding period");

  const data = await getPlanningData(token, periodId);
  if (!data.enabled || !data.activePeriod || data.activePeriod.id !== periodId) {
    throw new Error("Funding period not found");
  }
  const period = data.activePeriod;
  if (period.status === "closed") throw new Error("This period is already closed");

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id, options?.auditSource);
  const stmts: D1PreparedStatement[] = [
    db.prepare(`UPDATE funding_periods SET status = 'closed' WHERE id = ?`).bind(period.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "funding_period",
      entityId: period.id,
      before: { status: period.status },
      after: { status: "closed" },
    }),
  ];

  let nextPeriodId: string | null = null;
  if (options?.openNext) {
    const nextDate =
      options.nextPeriodDate ?? advancePeriodDate(period.period_date, period.cadence);
    if (!nextDate) {
      throw new Error(
        "Provide a next period date to carry leftovers forward for custom or irregular cadences",
      );
    }
    nextPeriodId = crypto.randomUUID();
    stmts.push(
      db
        .prepare(
          `INSERT INTO funding_periods (id, root_pot_id, period_date, expected_cents, actual_cents, cadence, label, status)
           VALUES (?, ?, ?, ?, NULL, ?, NULL, 'planned')`,
        )
        .bind(nextPeriodId, resolved.pot.id, nextDate, period.expected_cents, period.cadence),
    );
    for (const row of data.rows) {
      const carryRule = row.plan?.carry_rule ?? "add_on_top";
      const carryOut = computeCarryOut(
        row.leftCents,
        carryRule,
        row.plan?.carry_cap_cents ?? null,
      );
      const basePlanned = row.plan?.planned_cents ?? row.plannedCents;
      const nextPlanned = computeTargetAllocation(basePlanned, carryOut, carryRule);
      stmts.push(
        db
          .prepare(
            `INSERT INTO allocations (id, period_id, pot_id, planned_cents, allocated_cents, carried_in_cents)
             VALUES (?, ?, ?, ?, 0, ?)`,
          )
          .bind(crypto.randomUUID(), nextPeriodId, row.potId, nextPlanned, carryOut),
      );
    }
    stmts.push(
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "create",
        entity: "funding_period",
        entityId: nextPeriodId,
        after: {
          period_date: nextDate,
          expected_cents: period.expected_cents,
          cadence: period.cadence,
          carried_from_period_id: period.id,
        },
      }),
    );
  }

  await db.batch(stmts);
  return { ok: true, nextPeriodId };
}
