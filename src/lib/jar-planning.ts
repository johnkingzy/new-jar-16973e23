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
    leftoverCents: availableCents - totalNeededCents,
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
