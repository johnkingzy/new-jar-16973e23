import { describe, expect, it } from "vitest";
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
  findMatchingPendingEntry,
  suggestShortfallCuts,
} from "./jar-planning";

describe("jar-planning pure rules", () => {
  it("computes pot left with and without pending counted", () => {
    const base = {
      carriedInCents: 16_500,
      allocatedCents: 16_500,
      spentPostedCents: 10_000,
      spentPendingCents: 2_500,
      movedOutCents: 1_000,
      movedInCents: 500,
    };
    expect(computePotLeft({ ...base, countPending: true })).toBe(20_000);
    expect(computePotLeft({ ...base, countPending: false })).toBe(22_500);
  });

  it("applies carry rules (add_on_top, carry_none, refill_up_to) and carry caps", () => {
    expect(computeCarryOut(12_000, "add_on_top")).toBe(12_000);
    expect(computeCarryOut(12_000, "add_on_top", 10_000)).toBe(10_000);
    expect(computeCarryOut(12_000, "carry_none")).toBe(0);
    expect(computeCarryOut(-3_000, "carry_none")).toBe(0);
    expect(computeCarryOut(8_000, "refill_up_to")).toBe(8_000);
    expect(computeTargetAllocation(20_000, 8_000, "refill_up_to")).toBe(12_000);
    expect(computeTargetAllocation(20_000, 25_000, "refill_up_to")).toBe(0);
    expect(computeTargetAllocation(20_000, 8_000, "add_on_top")).toBe(20_000);
  });

  it("classifies pot plan status", () => {
    expect(computePlanStatus({ leftCents: -1, allocatedCents: 100, plannedCents: 100 })).toBe(
      "overspent",
    );
    expect(computePlanStatus({ leftCents: 50, allocatedCents: 50, plannedCents: 100 })).toBe(
      "under_plan",
    );
    expect(computePlanStatus({ leftCents: 50, allocatedCents: 100, plannedCents: 100 })).toBe(
      "on_plan",
    );
  });

  it("fills pots by priority order and reports shortfall without modifying inputs", () => {
    const result = buildFillSuggestions(
      [
        { potId: "rent", plannedCents: 120_000, carriedInCents: 0, carryRule: "add_on_top", fillPriority: 10 },
        { potId: "cc", plannedCents: 180_000, carriedInCents: 0, carryRule: "add_on_top", fillPriority: 50 },
        { potId: "car", plannedCents: 41_200, carriedInCents: 10_700, carryRule: "add_on_top", fillPriority: 20 },
      ],
      300_000,
    );
    expect(result.suggestions.map((s) => s.potId)).toEqual(["rent", "car", "cc"]);
    expect(result.suggestions[0]?.suggestedCents).toBe(120_000);
    expect(result.suggestions[1]?.suggestedCents).toBe(41_200);
    expect(result.suggestions[2]?.suggestedCents).toBe(138_800);
    expect(result.shortfallCents).toBe(41_200);
  });

  it("computes period summary leftover and shortfall", () => {
    const summary = computePeriodSummary(535_034, [
      { plannedCents: 54_000, allocatedCents: 54_000, carriedInCents: 0 },
      { plannedCents: 180_000, allocatedCents: 156_134, carriedInCents: 0 },
    ]);
    expect(summary.totalPlannedCents).toBe(234_000);
    expect(summary.totalAllocatedCents).toBe(210_134);
    expect(summary.leftoverCents).toBe(324_900);
    expect(summary.shortfallCents).toBe(0);
  });

  it("advances period dates for weekly, fortnightly, twice_monthly, monthly, and returns null for irregular", () => {
    expect(advancePeriodDate("2026-12-25", "weekly")).toBe("2027-01-01");
    expect(advancePeriodDate("2026-12-25", "fortnightly")).toBe("2027-01-08");
    expect(advancePeriodDate("2026-12-01", "twice_monthly")).toBe("2026-12-15");
    expect(advancePeriodDate("2026-12-15", "twice_monthly")).toBe("2027-01-01");
    expect(advancePeriodDate("2027-01-31", "monthly")).toBe("2027-02-28");
    expect(advancePeriodDate("2026-12-25", "irregular")).toBeNull();
    expect(advancePeriodDate("2026-12-25", "custom")).toBeNull();
  });

  it("suggests shortfall cuts starting from lowest fill priority (worked example 25 Dec $238.66)", () => {
    const suggestions = suggestShortfallCuts(
      [
        { potId: "rent", potName: "Rent", currentCents: 120_000, fillPriority: 10 },
        { potId: "cc", potName: "Credit-card repayment", currentCents: 180_000, fillPriority: 90 },
      ],
      23_866,
    );
    expect(suggestions).toEqual([
      {
        potId: "cc",
        potName: "Credit-card repayment",
        currentCents: 180_000,
        suggestedCutCents: 23_866,
        afterCutCents: 156_134,
      },
    ]);
  });

  it("aggregates sibling borrows and third-pot restores into movedIn/movedOut", () => {
    const moves = aggregateAdjustmentMoves([
      { kind: "borrow", from_pot_id: "rent", to_pot_id: "bills", amount_cents: 30_000 },
      { kind: "restore", from_pot_id: "savings", to_pot_id: "rent", amount_cents: 30_000 },
    ]);
    expect(moves.movedOut.get("rent")).toBe(30_000);
    expect(moves.movedIn.get("rent")).toBe(30_000);
    expect(moves.movedIn.get("bills")).toBe(30_000);
    expect(moves.movedOut.get("savings")).toBe(30_000);
  });

  it("computes spending room before and after pending, and due item gaps", () => {
    const room = computeSpendingRoom({
      plannedSetAsideCents: 156_134,
      postedSpendSinceCloseCents: 78_753,
      pendingSpendCents: 12_000,
    });
    expect(room.beforePendingCents).toBe(77_381);
    expect(room.afterPendingCents).toBe(65_381);

    const gap = computeDueItemGap(334_812, 100_000, 156_134);
    expect(gap.remainingDueCents).toBe(234_812);
    expect(gap.gapCents).toBe(78_678);
  });

  it("matches a posted transaction to the best pending candidate within account/amount/date window", () => {
    const matched = findMatchingPendingEntry(
      {
        amountCents: 4_500,
        entryDate: "2027-01-05",
        accountRef: "visa-1234",
        note: "Grocery Mart #42",
      },
      [
        {
          entryId: "p-wrong-acct",
          amountCents: 4_500,
          entryDate: "2027-01-04",
          accountRef: "mc-9999",
          note: "Grocery Mart",
        },
        {
          entryId: "p-match",
          amountCents: 4_500,
          entryDate: "2027-01-03",
          accountRef: "visa-1234",
          note: "Grocery Mart",
        },
      ],
    );
    expect(matched?.entryId).toBe("p-match");
  });
});
