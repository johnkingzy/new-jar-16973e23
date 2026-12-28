/**
 * Pure planning rules module shared by the web app, MCP server, and tests.
 * Takes settings and ledger aggregates as input; contains no preset-specific names.
 */
import type { CarryRule, PlanningCadence } from "@/db/types";

export const PLANNING_CADENCES: readonly PlanningCadence[] = [
  "weekly",
  "fortnightly",
  "twice_monthly",
  "monthly",
  "custom",
  "irregular",
];

export const CARRY_RULES: readonly CarryRule[] = ["add_on_top", "carry_none", "refill_up_to"];

export type PotPlanStatus = "on_plan" | "under_plan" | "overspent";

export interface PotLeftInput {
  carriedInCents: number;
  allocatedCents: number;
  spentPostedCents: number;
  spentPendingCents?: number | undefined;
  countPending?: boolean | undefined;
  movedOutCents?: number | undefined;
  movedInCents?: number | undefined;
}

/**
 * Pot left = carried in + allocated − spent posted − spent pending (if counted) − moved out + moved in
 */
export function computePotLeft(input: PotLeftInput): number {
  const pending = (input.countPending ?? true) ? (input.spentPendingCents ?? 0) : 0;
  return (
    input.carriedInCents +
    input.allocatedCents -
    input.spentPostedCents -
    pending -
    (input.movedOutCents ?? 0) +
    (input.movedInCents ?? 0)
  );
}

/**
 * How much of a pot's remaining balance carries into the next funding period.
 * - `carry_none`: always 0
 * - `add_on_top` / `refill_up_to`: carries positive leftover, capped by `carryCapCents` if set.
 *   Negative leftovers (overspending) carry as-is unless `carry_none`.
 */
export function computeCarryOut(
  leftCents: number,
  carryRule: CarryRule,
  carryCapCents?: number | null,
): number {
  if (carryRule === "carry_none") return 0;
  if (carryCapCents != null && leftCents > carryCapCents) {
    return carryCapCents;
  }
  return leftCents;
}

/**
 * Target allocation needed for a pot in the next period, respecting `refill_up_to`.
 */
export function computeTargetAllocation(
  plannedCents: number,
  carriedInCents: number,
  carryRule: CarryRule,
): number {
  if (carryRule === "refill_up_to") {
    return Math.max(0, plannedCents - Math.max(0, carriedInCents));
  }
  return Math.max(0, plannedCents);
}

export function computePlanStatus(input: {
  leftCents: number;
  allocatedCents: number;
  plannedCents: number;
}): PotPlanStatus {
  if (input.leftCents < 0) return "overspent";
  if (input.plannedCents > 0 && input.allocatedCents < input.plannedCents) return "under_plan";
  return "on_plan";
}

export interface PeriodSummary {
  availableCents: number;
  totalPlannedCents: number;
  totalAllocatedCents: number;
  totalCarriedInCents: number;
  leftoverCents: number;
  shortfallCents: number;
}

export function computePeriodSummary(
  availableCents: number,
  allocations: Array<{
    plannedCents: number;
    allocatedCents: number;
    carriedInCents: number;
  }>,
): PeriodSummary {
  let totalPlannedCents = 0;
  let totalAllocatedCents = 0;
  let totalCarriedInCents = 0;
  for (const a of allocations) {
    totalPlannedCents += a.plannedCents;
    totalAllocatedCents += a.allocatedCents;
    totalCarriedInCents += a.carriedInCents;
  }
  const leftoverCents = availableCents - totalAllocatedCents;
  const shortfallCents = Math.max(0, totalPlannedCents - availableCents);
  return {
    availableCents,
    totalPlannedCents,
    totalAllocatedCents,
    totalCarriedInCents,
    leftoverCents,
    shortfallCents,
  };
}

export interface FillCandidate {
  potId: string;
  plannedCents: number;
  carriedInCents: number;
  carryRule: CarryRule;
  fillPriority: number;
}

export interface SuggestedAllocation {
  potId: string;
  plannedCents: number;
  suggestedCents: number;
  carriedInCents: number;
  shortfallCents: number;
}

/**
 * Generates suggested allocations ordered by `fillPriority` (ascending — lower number fills first).
 * Never mutates anything; callers present suggestions to the user for confirmation.
 */
export function buildFillSuggestions(
  candidates: FillCandidate[],
  availableCents: number,
): {
  suggestions: SuggestedAllocation[];
  totalNeededCents: number;
  leftoverCents: number;
  shortfallCents: number;
} {
  const ordered = [...candidates].sort((a, b) => a.fillPriority - b.fillPriority);
  let remaining = Math.max(0, availableCents);
  let totalNeededCents = 0;
  const suggestions: SuggestedAllocation[] = [];

  for (const item of ordered) {
    const needed = computeTargetAllocation(item.plannedCents, item.carriedInCents, item.carryRule);
    totalNeededCents += needed;
    const suggested = Math.min(needed, remaining);
    remaining -= suggested;
    suggestions.push({
      potId: item.potId,
      plannedCents: needed,
      suggestedCents: suggested,
      carriedInCents: item.carriedInCents,
      shortfallCents: Math.max(0, needed - suggested),
    });
  }

  return {
    suggestions,
    totalNeededCents,
    leftoverCents: remaining,
    shortfallCents: Math.max(0, totalNeededCents - availableCents),
  };
}

/**
 * Advances a YYYY-MM-DD period date by one cadence step.
 * Returns null for `custom` or `irregular` cadences.
 */
export function advancePeriodDate(dateISO: string, cadence: PlanningCadence): string | null {
  if (cadence === "custom" || cadence === "irregular") return null;
  const parts = dateISO.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [y, m, d] = parts as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));

  if (cadence === "weekly") {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (cadence === "fortnightly") {
    dt.setUTCDate(dt.getUTCDate() + 14);
  } else if (cadence === "twice_monthly") {
    if (d < 15) {
      dt.setUTCDate(15);
    } else {
      dt.setUTCMonth(dt.getUTCMonth() + 1, 1);
    }
  } else if (cadence === "monthly") {
    const targetMonth = m; // 0-indexed next month
    const lastDay = new Date(Date.UTC(y, targetMonth + 1, 0)).getUTCDate();
    dt.setUTCFullYear(y, targetMonth, Math.min(d, lastDay));
  }

  return dt.toISOString().slice(0, 10);
}

export interface ShortfallCutSuggestion {
  potId: string;
  potName: string;
  currentCents: number;
  suggestedCutCents: number;
  afterCutCents: number;
}

/**
 * Suggests which pots could absorb a shortfall, starting from lowest fill priority
 * (highest `fillPriority` number) first. Never applied automatically.
 */
export function suggestShortfallCuts(
  candidates: Array<{
    potId: string;
    potName: string;
    currentCents: number;
    fillPriority: number;
  }>,
  shortfallCents: number,
): ShortfallCutSuggestion[] {
  if (shortfallCents <= 0) return [];
  const lowestFirst = [...candidates].sort((a, b) => b.fillPriority - a.fillPriority);
  let remaining = shortfallCents;
  const suggestions: ShortfallCutSuggestion[] = [];

  for (const pot of lowestFirst) {
    if (remaining <= 0) break;
    if (pot.currentCents <= 0) continue;
    const cut = Math.min(pot.currentCents, remaining);
    remaining -= cut;
    suggestions.push({
      potId: pot.potId,
      potName: pot.potName,
      currentCents: pot.currentCents,
      suggestedCutCents: cut,
      afterCutCents: pot.currentCents - cut,
    });
  }
  return suggestions;
}

/**
 * Aggregates sibling borrow/restore adjustments into per-pot movedIn / movedOut totals.
 */
export function aggregateAdjustmentMoves(
  adjustments: Array<{
    kind: "cut" | "borrow" | "restore";
    from_pot_id: string | null;
    to_pot_id: string | null;
    amount_cents: number;
  }>,
): { movedIn: Map<string, number>; movedOut: Map<string, number> } {
  const movedIn = new Map<string, number>();
  const movedOut = new Map<string, number>();
  for (const adj of adjustments) {
    if (adj.kind !== "borrow" && adj.kind !== "restore") continue;
    if (adj.from_pot_id) {
      movedOut.set(adj.from_pot_id, (movedOut.get(adj.from_pot_id) ?? 0) + adj.amount_cents);
    }
    if (adj.to_pot_id) {
      movedIn.set(adj.to_pot_id, (movedIn.get(adj.to_pot_id) ?? 0) + adj.amount_cents);
    }
  }
  return { movedIn, movedOut };
}

export interface SpendingRoom {
  plannedSetAsideCents: number;
  postedSpendSinceCloseCents: number;
  pendingSpendCents: number;
  beforePendingCents: number;
  afterPendingCents: number;
}

/**
 * Spending room for a pot with a due item (e.g. card statement):
 * before pending = planned set-aside − posted spend since close
 * after pending  = before pending − pending spend
 */
export function computeSpendingRoom(input: {
  plannedSetAsideCents: number;
  postedSpendSinceCloseCents: number;
  pendingSpendCents: number;
}): SpendingRoom {
  const beforePendingCents = input.plannedSetAsideCents - input.postedSpendSinceCloseCents;
  const afterPendingCents = beforePendingCents - input.pendingSpendCents;
  return {
    plannedSetAsideCents: input.plannedSetAsideCents,
    postedSpendSinceCloseCents: input.postedSpendSinceCloseCents,
    pendingSpendCents: input.pendingSpendCents,
    beforePendingCents,
    afterPendingCents,
  };
}

export function computeDueItemGap(
  dueCents: number,
  paidCents: number,
  potAvailableCents: number,
): { remainingDueCents: number; gapCents: number } {
  const remainingDueCents = Math.max(0, dueCents - paidCents);
  const gapCents = Math.max(0, remainingDueCents - Math.max(0, potAvailableCents));
  return { remainingDueCents, gapCents };
}

export interface PendingMatchCandidate {
  entryId: string;
  amountCents: number;
  entryDate: string;
  accountRef: string | null;
  note: string | null;
}

function daysBetweenISO(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return Number.POSITIVE_INFINITY;
  return Math.abs(Math.round((ta - tb) / 86_400_000));
}

/**
 * Finds the best matching pending entry for an incoming posted transaction
 * using account_ref (when present on both), amount tolerance, date window, and note/merchant overlap.
 */
export function findMatchingPendingEntry(
  posted: {
    amountCents: number;
    entryDate: string;
    accountRef?: string | null | undefined;
    note?: string | null | undefined;
  },
  pendingCandidates: PendingMatchCandidate[],
  options?: { amountToleranceCents?: number | undefined; maxDaysDiff?: number | undefined },
): PendingMatchCandidate | null {
  const tolerance = options?.amountToleranceCents ?? 0;
  const maxDays = options?.maxDaysDiff ?? 7;
  const postedNote = (posted.note ?? "").trim().toLowerCase();

  let best: { candidate: PendingMatchCandidate; score: number } | null = null;
  for (const cand of pendingCandidates) {
    if (posted.accountRef && cand.accountRef && posted.accountRef !== cand.accountRef) continue;
    const amtDiff = Math.abs(cand.amountCents - posted.amountCents);
    if (amtDiff > tolerance) continue;
    const dayDiff = daysBetweenISO(cand.entryDate, posted.entryDate);
    if (dayDiff > maxDays) continue;

    let score = 100 - dayDiff * 5 - amtDiff;
    if (posted.accountRef && cand.accountRef && posted.accountRef === cand.accountRef) {
      score += 50;
    }
    const candNote = (cand.note ?? "").trim().toLowerCase();
    if (postedNote && candNote && (postedNote.includes(candNote) || candNote.includes(postedNote))) {
      score += 30;
    }
    if (!best || score > best.score) {
      best = { candidate: cand, score };
    }
  }
  return best?.candidate ?? null;
}
