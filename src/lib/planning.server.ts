import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import {
  fromBool,
  isUniqueViolation,
  mapAllocation,
  mapDueItem,
  mapEntry,
  mapEntryState,
  mapFundingPeriod,
  mapPotAdjustment,
  mapPotPlan,
  placeholders,
  type RawRow,
} from "@/db/mappers";
import type {
  AllocationRow,
  AuditSource,
  CarryRule,
  DueItemKind,
  DueItemRow,
  DueItemStatus,
  EntryState,
  EntryStateRow,
  FundingPeriodRow,
  FundingPeriodStatus,
  PlanningCadence,
  PotAdjustmentRow,
  PotPlanRow,
} from "@/db/types";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { todayISO } from "./jar-format";
import {
  advancePeriodDate,
  aggregateAdjustmentMoves,
  buildFillSuggestions,
  computeCarryOut,
  computeDueItemGap,
  computePeriodSummary,
  computePlanStatus,
  computePotLeft,
  computeSpendingRoom,
  computeTargetAllocation,
  suggestShortfallCuts,
  type PeriodSummary,
  type PotPlanStatus,
  type ShortfallCutSuggestion,
  type SpendingRoom,
} from "./jar-planning";
import { getJarSettings } from "./jar-settings.server";
import { loadSubtree, resolveLink } from "./pot-scope.server";
import { getPresetById } from "./presets";

export interface PotPlanViewRow {
  potId: string;
  potName: string;
  plan: PotPlanRow | null;
  hasAllocation: boolean;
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

export interface DueItemView extends DueItemRow {
  potName: string;
  effectiveStatus: DueItemStatus;
  remainingDueCents: number;
  gapCents: number;
  spendingRoom: SpendingRoom;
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
  uncoveredShortfallCents: number;
  adjustments: PotAdjustmentRow[];
  openBorrows: PotAdjustmentRow[];
  shortfallSuggestions: ShortfallCutSuggestion[];
  dueItems: DueItemView[];
}

/**
 * Computes spend/moves for each pot during the active period window:
 * `[activePeriod.period_date, nextPeriodDate)` (or up to `today` / all entries from `period_date` onward).
 */
function aggregatePotPeriodActivity(
  entries: ReturnType<typeof mapEntry>[],
  stateByEntryId: Map<string, EntryStateRow>,
  periodStart: string,
  periodEndExclusive: string | null,
  today: string,
) {
  const spentPosted = new Map<string, number>();
  const spentPending = new Map<string, number>();
  const movedOut = new Map<string, number>();
  const movedIn = new Map<string, number>();

  for (const e of entries) {
    if (e.entry_date < periodStart) continue;
    if (e.entry_date > today) continue;
    if (periodEndExclusive && e.entry_date >= periodEndExclusive) continue;

    const state = stateByEntryId.get(e.id)?.state ?? "posted";
    if (state === "void" || state === "matched") continue;

    if (e.transfer_pot_id) {
      if (state === "pending") continue;
      if (e.direction === "out") {
        movedOut.set(e.pot_id, (movedOut.get(e.pot_id) ?? 0) + e.amount);
      } else {
        movedIn.set(e.pot_id, (movedIn.get(e.pot_id) ?? 0) + e.amount);
      }
    } else if (e.direction === "out") {
      if (state === "pending") {
        spentPending.set(e.pot_id, (spentPending.get(e.pot_id) ?? 0) + e.amount);
      } else {
        spentPosted.set(e.pot_id, (spentPosted.get(e.pot_id) ?? 0) + e.amount);
      }
    } else if (state === "posted") {
      // Non-transfer posted inflows (e.g. refunds or direct deposits) restore pot left.
      movedIn.set(e.pot_id, (movedIn.get(e.pot_id) ?? 0) + e.amount);
    }
  }

  return { spentPosted, spentPending, movedOut, movedIn };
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
      uncoveredShortfallCents: 0,
      adjustments: [],
      openBorrows: [],
      shortfallSuggestions: [],
      dueItems: [],
    };
  }

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const subJars = tree.filter((p) => p.id !== resolved.pot.id);
  const potIds = tree.map((p) => p.id);
  const ph = placeholders(potIds.length);

  const [plansRes, periodsRes, entriesRes, adjustmentsRes, dueItemsRes] = await Promise.all([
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
    db
      .prepare(
        `SELECT * FROM pot_adjustments
         WHERE root_pot_id = ?
         ORDER BY created_at DESC`,
      )
      .bind(resolved.pot.id)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT * FROM due_items
         WHERE pot_id IN (${ph}) AND deleted_at IS NULL
         ORDER BY due_date ASC`,
      )
      .bind(...potIds)
      .all<RawRow>(),
  ]);

  const entries = (entriesRes.results ?? []).map(mapEntry);
  const stateByEntryId = new Map<string, EntryStateRow>();
  if (entries.length > 0) {
    const CHUNK = 80;
    for (let i = 0; i < entries.length; i += CHUNK) {
      const slice = entries.slice(i, i + CHUNK).map((e) => e.id);
      const statesRes = await db
        .prepare(`SELECT * FROM entry_states WHERE entry_id IN (${placeholders(slice.length)})`)
        .bind(...slice)
        .all<RawRow>();
      for (const r of statesRes.results ?? []) {
        const st = mapEntryState(r);
        stateByEntryId.set(st.entry_id, st);
      }
    }
  }

  const allAdjustments = (adjustmentsRes.results ?? []).map(mapPotAdjustment);
  const openBorrows = allAdjustments.filter((a) => a.kind === "borrow" && a.status === "open");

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

  const activity = activePeriod
    ? aggregatePotPeriodActivity(
        entries,
        stateByEntryId,
        activePeriod.period_date,
        nextPeriodDate,
        today,
      )
    : {
        spentPosted: new Map<string, number>(),
        spentPending: new Map<string, number>(),
        movedOut: new Map<string, number>(),
        movedIn: new Map<string, number>(),
      };

  const periodAdjustments = activePeriod
    ? allAdjustments.filter((a) => a.period_id === activePeriod.id)
    : [];
  const adjMoves = aggregateAdjustmentMoves(periodAdjustments);

  const targetPots = subJars.length > 0 ? subJars : tree;
  const rows: PotPlanViewRow[] = targetPots
    .map((pot) => {
      const plan = plansByPot.get(pot.id) ?? null;
      const alloc = allocsByPot.get(pot.id) ?? null;
      const carriedInCents = alloc?.carried_in_cents ?? 0;
      const plannedCents = alloc?.planned_cents ?? plan?.planned_cents ?? 0;
      const allocatedCents = alloc?.allocated_cents ?? 0;
      const spentPostedCents = activity.spentPosted.get(pot.id) ?? 0;
      const spentPendingCents = activity.spentPending.get(pot.id) ?? 0;
      const movedOutCents =
        (activity.movedOut.get(pot.id) ?? 0) + (adjMoves.movedOut.get(pot.id) ?? 0);
      const movedInCents =
        (activity.movedIn.get(pot.id) ?? 0) + (adjMoves.movedIn.get(pot.id) ?? 0);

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
        hasAllocation: alloc !== null,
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

  const availableCents = activePeriod
    ? (activePeriod.actual_cents ?? activePeriod.expected_cents)
    : 0;
  const effectiveCommittedCents = rows.reduce(
    (sum, r) => sum + (r.hasAllocation ? r.allocatedCents : r.plannedCents),
    0,
  );
  const uncoveredShortfallCents = activePeriod
    ? Math.max(0, effectiveCommittedCents - availableCents)
    : 0;

  const shortfallSuggestions =
    uncoveredShortfallCents > 0
      ? suggestShortfallCuts(
          rows.map((r) => ({
            potId: r.potId,
            potName: r.potName,
            currentCents: r.hasAllocation ? r.allocatedCents : r.plannedCents,
            fillPriority: r.plan?.fill_priority ?? 100,
          })),
          uncoveredShortfallCents,
        )
      : [];

  const rowByPotId = new Map(rows.map((r) => [r.potId, r]));
  const nameByPotId = new Map(tree.map((p) => [p.id, p.name]));
  const dueItems: DueItemView[] = (dueItemsRes.results ?? []).map((raw) => {
    const item = mapDueItem(raw);
    const potRow = rowByPotId.get(item.pot_id);
    const potAvailable = potRow ? potRow.leftCents : 0;
    const effectiveStatus: DueItemStatus =
      item.status === "paid" || (item.due_cents > 0 && item.paid_cents >= item.due_cents)
        ? "paid"
        : item.due_date < today
          ? "overdue"
          : "open";
    const { remainingDueCents, gapCents } =
      effectiveStatus === "paid"
        ? { remainingDueCents: 0, gapCents: 0 }
        : computeDueItemGap(item.due_cents, item.paid_cents, potAvailable);

    // Spending room since close_date (or active period start if close_date not set).
    // Posted inflows inside the active period are already included in potRow.movedInCents
    // (and thus plannedSetAside), so only subtract posted inflows that predate the active period.
    const sinceDate = item.close_date ?? activePeriod?.period_date ?? "0000-01-01";
    const activePeriodStart = activePeriod?.period_date ?? null;
    let postedSinceClose = 0;
    let pendingSinceClose = 0;
    for (const e of entries) {
      if (e.pot_id !== item.pot_id) continue;
      if (e.transfer_pot_id) continue;
      if (e.entry_date < sinceDate || e.entry_date > today) continue;
      if (nextPeriodDate && e.entry_date >= nextPeriodDate) continue;
      const st = stateByEntryId.get(e.id)?.state ?? "posted";
      if (st === "void" || st === "matched") continue;
      if (e.direction === "out") {
        if (st === "pending") pendingSinceClose += e.amount;
        else postedSinceClose += e.amount;
      } else if (st === "posted" && activePeriodStart && e.entry_date < activePeriodStart) {
        postedSinceClose -= e.amount;
      }
    }

    const plannedSetAside = potRow
      ? potRow.carriedInCents +
        (potRow.hasAllocation ? potRow.allocatedCents : potRow.plannedCents) +
        potRow.movedInCents -
        potRow.movedOutCents
      : 0;
    const spendingRoom = computeSpendingRoom({
      plannedSetAsideCents: plannedSetAside,
      postedSpendSinceCloseCents: postedSinceClose,
      pendingSpendCents: pendingSinceClose,
    });

    return {
      ...item,
      potName: nameByPotId.get(item.pot_id) ?? "Pot",
      effectiveStatus,
      remainingDueCents,
      gapCents,
      spendingRoom,
    };
  });

  return {
    enabled: true,
    periodLabel: settings.period_label,
    timezone: settings.timezone,
    today,
    periods,
    activePeriod,
    rows,
    summary,
    uncoveredShortfallCents,
    adjustments: periodAdjustments,
    openBorrows,
    shortfallSuggestions,
    dueItems,
  };
}

export async function upsertPotPlan(
  token: string,
  input: {
    potId: string;
    plannedCents?: number | undefined;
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
  const plannedCents = input.plannedCents ?? before?.planned_cents ?? 0;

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
        plannedCents,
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
        planned_cents: plannedCents,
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
  const cadence = input.cadence ?? getPresetById(settings.preset_id)?.cadence ?? "monthly";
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

export async function completePlanningSetup(
  token: string,
  input: {
    periodLabel: string;
    periodDate?: string | undefined;
    expectedCents: number;
    cadence: PlanningCadence;
    plans: Array<{
      potId: string;
      plannedCents: number;
      carryRule: CarryRule;
      fillPriority: number;
    }>;
  },
): Promise<{ periodId: string | null }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can turn on planning");

  const periodLabel = input.periodLabel.trim() || "Period";
  if (periodLabel.length > 40) throw new Error("Period label is too long");
  if (input.periodDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.periodDate)) {
    throw new Error("Start date must be YYYY-MM-DD");
  }
  if (input.expectedCents < 0) throw new Error("Expected amount cannot be negative");

  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = new Set(tree.map((p) => p.id));
  for (const plan of input.plans) {
    if (!treeIds.has(plan.potId)) throw new Error("That jar isn't part of this link");
    if (plan.plannedCents < 0) throw new Error("Planned amount cannot be negative");
  }

  const db = await getDb();
  const before = await getJarSettings(resolved.pot.id);
  const nextSettings = {
    planning_enabled: true,
    person_required: before.person_required,
    timezone: before.timezone,
    period_label: periodLabel,
    preset_id: before.preset_id,
  };
  const audit = await resolveAuditActor(resolved.link.id);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO jar_settings (root_pot_id, planning_enabled, person_required, timezone, period_label, preset_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(root_pot_id) DO UPDATE SET
           planning_enabled = excluded.planning_enabled,
           person_required = excluded.person_required,
           timezone = excluded.timezone,
           period_label = excluded.period_label,
           preset_id = excluded.preset_id,
           updated_at = excluded.updated_at`,
      )
      .bind(
        resolved.pot.id,
        fromBool(nextSettings.planning_enabled),
        fromBool(nextSettings.person_required),
        nextSettings.timezone,
        nextSettings.period_label,
        nextSettings.preset_id,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "jar_settings",
      entityId: resolved.pot.id,
      before,
      after: nextSettings,
    }),
  ];

  let periodId: string | null = null;
  if (input.periodDate) {
    const existingPeriod = await db
      .prepare(
        `SELECT id FROM funding_periods
         WHERE root_pot_id = ? AND deleted_at IS NULL AND status != 'closed'
         LIMIT 1`,
      )
      .bind(resolved.pot.id)
      .first<{ id: string }>();
    if (!existingPeriod) {
      periodId = crypto.randomUUID();
      stmts.push(
        db
          .prepare(
            `INSERT INTO funding_periods (id, root_pot_id, period_date, expected_cents, actual_cents, cadence, label, status)
             VALUES (?, ?, ?, ?, NULL, ?, ?, 'planned')`,
          )
          .bind(
            periodId,
            resolved.pot.id,
            input.periodDate,
            input.expectedCents,
            input.cadence,
            periodLabel,
          ),
        buildAuditStatement(db, {
          rootPotId: resolved.pot.id,
          actor: audit.actor,
          source: audit.source,
          action: "create",
          entity: "funding_period",
          entityId: periodId,
          after: {
            period_date: input.periodDate,
            expected_cents: input.expectedCents,
            actual_cents: null,
            cadence: input.cadence,
            label: periodLabel,
            status: "planned",
          },
        }),
      );
    } else {
      periodId = existingPeriod.id;
    }
  }

  for (const plan of input.plans) {
    if (plan.plannedCents <= 0 && plan.carryRule === "add_on_top") continue;
    stmts.push(
      db
        .prepare(
          `INSERT INTO pot_plans (
             pot_id, planned_cents, carry_rule, carry_cap_cents,
             fill_priority, count_pending, due_items_enabled, updated_at
           )
           VALUES (?, ?, ?, NULL, ?, 1, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
           ON CONFLICT(pot_id) DO UPDATE SET
             planned_cents = excluded.planned_cents,
             carry_rule = excluded.carry_rule,
             fill_priority = excluded.fill_priority,
             updated_at = excluded.updated_at`,
        )
        .bind(plan.potId, plan.plannedCents, plan.carryRule, plan.fillPriority),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "pot_plan",
        entityId: plan.potId,
        after: {
          pot_id: plan.potId,
          planned_cents: plan.plannedCents,
          carry_rule: plan.carryRule,
          fill_priority: plan.fillPriority,
        },
      }),
    );
  }

  await db.batch(stmts);
  return { periodId };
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

export async function recordCut(
  token: string,
  input: {
    periodId: string;
    potId: string;
    newAllocatedCents: number;
    reason?: string | null | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true; adjustmentId: string; cutCents: number }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to record shortfall cuts");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");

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
  if (period.status === "closed") throw new Error("This period is already closed");

  const tree = await loadSubtree(resolved.pot.id);
  if (!tree.some((p) => p.id === input.potId)) {
    throw new Error("That jar isn't part of this link");
  }

  const [allocRaw, planRaw] = await Promise.all([
    db
      .prepare(`SELECT * FROM allocations WHERE period_id = ? AND pot_id = ? LIMIT 1`)
      .bind(period.id, input.potId)
      .first<RawRow>(),
    db.prepare(`SELECT * FROM pot_plans WHERE pot_id = ? LIMIT 1`).bind(input.potId).first<RawRow>(),
  ]);

  const alloc = allocRaw ? mapAllocation(allocRaw) : null;
  const plan = planRaw ? mapPotPlan(planRaw) : null;
  const originalCents = alloc !== null ? alloc.allocated_cents : (plan?.planned_cents ?? 0);

  if (input.newAllocatedCents < 0 || input.newAllocatedCents >= originalCents) {
    throw new Error("New amount must be less than the current planned or allocated amount");
  }
  const cutCents = originalCents - input.newAllocatedCents;
  const adjustmentId = crypto.randomUUID();
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  await db.batch([
    db
      .prepare(
        `INSERT INTO allocations (id, period_id, pot_id, planned_cents, allocated_cents, carried_in_cents, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(period_id, pot_id) DO UPDATE SET
           allocated_cents = excluded.allocated_cents,
           reason = excluded.reason`,
      )
      .bind(
        alloc?.id ?? crypto.randomUUID(),
        period.id,
        input.potId,
        alloc?.planned_cents ?? plan?.planned_cents ?? originalCents,
        input.newAllocatedCents,
        alloc?.carried_in_cents ?? 0,
        input.reason ?? "Shortfall cut",
      ),
    db
      .prepare(
        `INSERT INTO pot_adjustments (
           id, root_pot_id, period_id, pot_id, kind, amount_cents, original_cents, status, reason
         )
         VALUES (?, ?, ?, ?, 'cut', ?, ?, 'closed', ?)`,
      )
      .bind(
        adjustmentId,
        resolved.pot.id,
        period.id,
        input.potId,
        cutCents,
        originalCents,
        input.reason ?? null,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "pot_adjustment",
      entityId: adjustmentId,
      before: { pot_id: input.potId, allocated_cents: originalCents },
      after: {
        kind: "cut",
        pot_id: input.potId,
        allocated_cents: input.newAllocatedCents,
        cut_cents: cutCents,
        reason: input.reason ?? null,
      },
    }),
  ]);

  return { ok: true, adjustmentId, cutCents };
}

export async function recordBorrow(
  token: string,
  input: {
    periodId: string;
    fromPotId: string;
    toPotId: string;
    amountCents: number;
    restoreBy?: string | null | undefined;
    reason?: string | null | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true; adjustmentId: string }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to record borrows");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");
  if (input.fromPotId === input.toPotId) {
    throw new Error("Pick two different pots for a borrow");
  }
  if (input.amountCents <= 0) throw new Error("Amount must be greater than zero");

  const tree = await loadSubtree(resolved.pot.id);
  const byId = new Map(tree.map((p) => [p.id, p]));
  const fromPot = byId.get(input.fromPotId);
  const toPot = byId.get(input.toPotId);
  if (!fromPot || !toPot) {
    throw new Error("Both pots must belong to this jar");
  }
  if (!fromPot.parent_pot_id || fromPot.parent_pot_id !== toPot.parent_pot_id) {
    throw new Error("Borrows must be between sibling sub-jars");
  }

  const db = await getDb();
  const periodRaw = await db
    .prepare(
      `SELECT status FROM funding_periods
       WHERE id = ? AND root_pot_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(input.periodId, resolved.pot.id)
    .first<{ status: string }>();
  if (!periodRaw) throw new Error("Funding period not found");
  if (periodRaw.status === "closed") throw new Error("This period is already closed");

  const adjustmentId = crypto.randomUUID();
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  await db.batch([
    db
      .prepare(
        `INSERT INTO pot_adjustments (
           id, root_pot_id, period_id, pot_id, kind, from_pot_id, to_pot_id,
           amount_cents, restore_by, status, reason
         )
         VALUES (?, ?, ?, ?, 'borrow', ?, ?, ?, ?, 'open', ?)`,
      )
      .bind(
        adjustmentId,
        resolved.pot.id,
        input.periodId ?? null,
        input.toPotId,
        input.fromPotId,
        input.toPotId,
        input.amountCents,
        input.restoreBy ?? null,
        input.reason ?? null,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "pot_adjustment",
      entityId: adjustmentId,
      after: {
        kind: "borrow",
        from_pot_id: input.fromPotId,
        to_pot_id: input.toPotId,
        amount_cents: input.amountCents,
        restore_by: input.restoreBy ?? null,
        reason: input.reason ?? null,
      },
    }),
  ]);

  return { ok: true, adjustmentId };
}

export async function recordRestore(
  token: string,
  input: {
    borrowAdjustmentId: string;
    periodId: string;
    fromPotId?: string | undefined;
    reason?: string | null | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true; adjustmentId: string }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to restore borrows");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");

  const db = await getDb();
  const borrowRaw = await db
    .prepare(
      `SELECT * FROM pot_adjustments
       WHERE id = ? AND root_pot_id = ? AND kind = 'borrow' AND status = 'open'
       LIMIT 1`,
    )
    .bind(input.borrowAdjustmentId, resolved.pot.id)
    .first<RawRow>();
  if (!borrowRaw) throw new Error("Open borrow not found");
  const borrow = mapPotAdjustment(borrowRaw);
  if (!borrow.from_pot_id) throw new Error("Original lending pot is missing");

  const restoringFromPotId = input.fromPotId ?? borrow.to_pot_id;
  if (!restoringFromPotId) throw new Error("Pick a pot to restore from");
  if (restoringFromPotId === borrow.from_pot_id) {
    throw new Error("Pick a different pot to restore from");
  }

  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = new Set(tree.map((p) => p.id));
  if (!treeIds.has(restoringFromPotId) || !treeIds.has(borrow.from_pot_id)) {
    throw new Error("Both pots must belong to this jar");
  }

  const periodRaw = await db
    .prepare(
      `SELECT status FROM funding_periods
       WHERE id = ? AND root_pot_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(input.periodId, resolved.pot.id)
    .first<{ status: string }>();
  if (!periodRaw) throw new Error("Funding period not found");
  if (periodRaw.status === "closed") throw new Error("This period is already closed");

  const restoreId = crypto.randomUUID();
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  try {
    await db.batch([
      db
        .prepare(`UPDATE pot_adjustments SET status = 'restored' WHERE id = ? AND status = 'open'`)
        .bind(borrow.id),
      db
        .prepare(
          `INSERT INTO pot_adjustments (
             id, root_pot_id, period_id, pot_id, kind, from_pot_id, to_pot_id,
             amount_cents, restored_adjustment_id, status, reason
           )
           VALUES (?, ?, ?, ?, 'restore', ?, ?, ?, ?, 'closed', ?)`,
        )
        .bind(
          restoreId,
          resolved.pot.id,
          input.periodId,
          borrow.from_pot_id,
          restoringFromPotId,
          borrow.from_pot_id,
          borrow.amount_cents,
          borrow.id,
          input.reason ?? null,
        ),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "create",
        entity: "pot_adjustment",
        entityId: restoreId,
        before: { borrow_id: borrow.id, status: "open" },
        after: {
          kind: "restore",
          borrow_id: borrow.id,
          from_pot_id: restoringFromPotId,
          to_pot_id: borrow.from_pot_id,
          amount_cents: borrow.amount_cents,
        },
      }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new Error("This borrow was already restored");
    }
    throw err;
  }

  return { ok: true, adjustmentId: restoreId };
}

export async function setEntryState(
  token: string,
  input: {
    entryId: string;
    state: Exclude<EntryState, "matched">;
    accountRef?: string | null | undefined;
    externalId?: string | null | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to change entry state");
  }

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = new Set(tree.map((p) => p.id));

  const entry = await db
    .prepare(`SELECT id, pot_id FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(input.entryId)
    .first<{ id: string; pot_id: string }>();
  if (!entry || !treeIds.has(entry.pot_id)) throw new Error("Entry not found");

  const existingRaw = await db
    .prepare(`SELECT * FROM entry_states WHERE entry_id = ? LIMIT 1`)
    .bind(input.entryId)
    .first<RawRow>();
  const before = existingRaw ? mapEntryState(existingRaw) : null;
  if (before?.state === "matched") {
    throw new Error("A matched pending entry cannot change state");
  }
  if (input.state !== "posted") {
    const linkedPending = await db
      .prepare(`SELECT entry_id FROM entry_states WHERE posted_entry_id = ? LIMIT 1`)
      .bind(input.entryId)
      .first<{ entry_id: string }>();
    if (linkedPending) {
      throw new Error("This entry is matched to a pending charge and must remain posted");
    }
  }

  const nextAccountRef = input.accountRef === undefined ? (before?.account_ref ?? null) : input.accountRef;
  const nextExternalId = input.externalId === undefined ? (before?.external_id ?? null) : input.externalId;
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  await db.batch([
    db
      .prepare(
        `INSERT INTO entry_states (entry_id, state, account_ref, external_id, updated_at)
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(entry_id) DO UPDATE SET
           state = excluded.state,
           account_ref = excluded.account_ref,
           external_id = excluded.external_id,
           updated_at = excluded.updated_at`,
      )
      .bind(input.entryId, input.state, nextAccountRef, nextExternalId),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "update",
      entity: "entry_state",
      entityId: input.entryId,
      before,
      after: { state: input.state, account_ref: nextAccountRef, external_id: nextExternalId },
    }),
  ]);

  return { ok: true };
}

export async function matchPendingToPosted(
  token: string,
  input: {
    pendingEntryId: string;
    postedEntryId: string;
    auditSource?: AuditSource | undefined;
  },
): Promise<{ ok: true }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to match pending entries");
  }
  if (input.pendingEntryId === input.postedEntryId) {
    throw new Error("Pending and posted entries must be different");
  }

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const treeIds = new Set(tree.map((p) => p.id));

  const [pendingEntry, postedEntry, pendingStateRaw, postedStateRaw] = await Promise.all([
    db
      .prepare(
        `SELECT id, pot_id, direction, transfer_pot_id
         FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      )
      .bind(input.pendingEntryId)
      .first<{ id: string; pot_id: string; direction: string; transfer_pot_id: string | null }>(),
    db
      .prepare(
        `SELECT id, pot_id, direction, transfer_pot_id
         FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      )
      .bind(input.postedEntryId)
      .first<{ id: string; pot_id: string; direction: string; transfer_pot_id: string | null }>(),
    db
      .prepare(`SELECT * FROM entry_states WHERE entry_id = ? LIMIT 1`)
      .bind(input.pendingEntryId)
      .first<RawRow>(),
    db
      .prepare(`SELECT * FROM entry_states WHERE entry_id = ? LIMIT 1`)
      .bind(input.postedEntryId)
      .first<RawRow>(),
  ]);

  if (!pendingEntry || !treeIds.has(pendingEntry.pot_id)) throw new Error("Pending entry not found");
  if (!postedEntry || !treeIds.has(postedEntry.pot_id)) throw new Error("Posted entry not found");
  if (pendingEntry.pot_id !== postedEntry.pot_id) {
    throw new Error("Pending and posted entries must be in the same pot");
  }
  if (pendingEntry.direction !== postedEntry.direction) {
    throw new Error("Pending and posted entries must have the same direction");
  }
  if (pendingEntry.transfer_pot_id || postedEntry.transfer_pot_id) {
    throw new Error("Moves between jars cannot be matched as pending charges");
  }
  const before = pendingStateRaw ? mapEntryState(pendingStateRaw) : null;
  if (!before || before.state !== "pending") {
    throw new Error("Source entry is not pending");
  }
  const postedState = postedStateRaw ? mapEntryState(postedStateRaw).state : "posted";
  if (postedState !== "posted") {
    throw new Error("Target entry must be posted");
  }

  const nowIso = new Date().toISOString();
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  try {
    const [updateRes] = await db.batch([
      db
        .prepare(
          `UPDATE entry_states
           SET state = 'matched', posted_entry_id = ?, matched_at = ?, updated_at = ?
           WHERE entry_id = ? AND state = 'pending'
           RETURNING entry_id`,
        )
        .bind(input.postedEntryId, nowIso, nowIso, input.pendingEntryId),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "entry_state",
        entityId: input.pendingEntryId,
        before,
        after: { state: "matched", posted_entry_id: input.postedEntryId, matched_at: nowIso },
      }),
    ]);
    const claimed = (updateRes?.results as Array<{ entry_id: string }> | undefined)?.[0];
    if (!claimed) throw new Error("Source entry is no longer pending");
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new Error("That posted entry is already matched to another pending charge");
    }
    throw err;
  }

  return { ok: true };
}

export async function upsertDueItem(
  token: string,
  input: {
    id?: string | undefined;
    potId: string;
    kind?: DueItemKind | undefined;
    label: string;
    accountRef?: string | null | undefined;
    closeDate?: string | null | undefined;
    dueDate: string;
    dueCents: number;
    minimumCents?: number | null | undefined;
    paidCents?: number | undefined;
    status?: DueItemStatus | undefined;
    auditSource?: AuditSource | undefined;
  },
): Promise<DueItemRow> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to manage due items");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");

  const tree = await loadSubtree(resolved.pot.id);
  if (!tree.some((p) => p.id === input.potId)) {
    throw new Error("That jar isn't part of this link");
  }

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id, input.auditSource);

  if (input.id) {
    const existingRaw = await db
      .prepare(`SELECT * FROM due_items WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(input.id)
      .first<RawRow>();
    if (!existingRaw) throw new Error("Due item not found");
    const before = mapDueItem(existingRaw);
    if (!tree.some((p) => p.id === before.pot_id)) throw new Error("Due item not found");

    const paidCents = input.paidCents === undefined ? before.paid_cents : input.paidCents;
    const computedStatus: DueItemStatus =
      input.status ?? (input.dueCents > 0 && paidCents >= input.dueCents ? "paid" : "open");

    await db.batch([
      db
        .prepare(
          `UPDATE due_items
           SET pot_id = ?, kind = ?, label = ?, account_ref = ?, close_date = ?,
               due_date = ?, due_cents = ?, minimum_cents = ?, paid_cents = ?, status = ?
           WHERE id = ? AND deleted_at IS NULL`,
        )
        .bind(
          input.potId,
          input.kind ?? before.kind,
          input.label,
          input.accountRef === undefined ? before.account_ref : input.accountRef,
          input.closeDate === undefined ? before.close_date : input.closeDate,
          input.dueDate,
          input.dueCents,
          input.minimumCents === undefined ? before.minimum_cents : input.minimumCents,
          paidCents,
          computedStatus,
          input.id,
        ),
      buildAuditStatement(db, {
        rootPotId: resolved.pot.id,
        actor: audit.actor,
        source: audit.source,
        action: "update",
        entity: "due_item",
        entityId: input.id,
        before,
        after: {
          pot_id: input.potId,
          label: input.label,
          due_date: input.dueDate,
          due_cents: input.dueCents,
          paid_cents: paidCents,
          status: computedStatus,
        },
      }),
    ]);

    const updated = await db
      .prepare(`SELECT * FROM due_items WHERE id = ? LIMIT 1`)
      .bind(input.id)
      .first<RawRow>();
    if (!updated) throw new Error("Failed to update due item");
    return mapDueItem(updated);
  }

  const paidCents = input.paidCents ?? 0;
  const computedStatus: DueItemStatus =
    input.status ?? (input.dueCents > 0 && paidCents >= input.dueCents ? "paid" : "open");
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO due_items (
           id, pot_id, kind, label, account_ref, close_date, due_date,
           due_cents, minimum_cents, paid_cents, status
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.potId,
        input.kind ?? "bill",
        input.label,
        input.accountRef ?? null,
        input.closeDate ?? null,
        input.dueDate,
        input.dueCents,
        input.minimumCents ?? null,
        paidCents,
        computedStatus,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "due_item",
      entityId: id,
      after: {
        pot_id: input.potId,
        kind: input.kind ?? "bill",
        label: input.label,
        due_date: input.dueDate,
        due_cents: input.dueCents,
        paid_cents: paidCents,
        status: computedStatus,
      },
    }),
  ]);

  const inserted = await db
    .prepare(`SELECT * FROM due_items WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<RawRow>();
  if (!inserted) throw new Error("Failed to create due item");
  return mapDueItem(inserted);
}

export async function deleteDueItem(
  token: string,
  dueItemId: string,
  auditSource?: AuditSource,
): Promise<{ ok: true }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner" && resolved.link.role !== "editor") {
    throw new Error("Not allowed to remove due items");
  }
  const settings = await getJarSettings(resolved.pot.id);
  if (!settings.planning_enabled) throw new Error("Planning is off for this jar");

  const db = await getDb();
  const tree = await loadSubtree(resolved.pot.id);
  const existingRaw = await db
    .prepare(`SELECT * FROM due_items WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(dueItemId)
    .first<RawRow>();
  if (!existingRaw) throw new Error("Due item not found");
  const before = mapDueItem(existingRaw);
  if (!tree.some((p) => p.id === before.pot_id)) throw new Error("Due item not found");

  const audit = await resolveAuditActor(resolved.link.id, auditSource);
  const nowIso = new Date().toISOString();
  const deleteGroup = crypto.randomUUID();

  await db.batch([
    db
      .prepare(
        `UPDATE due_items
         SET deleted_at = ?, deleted_by = ?, delete_group = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(nowIso, audit.actor, deleteGroup, dueItemId),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "delete",
      entity: "due_item",
      entityId: dueItemId,
      before: { ...before, delete_group: deleteGroup },
      after: null,
    }),
  ]);

  return { ok: true };
}
