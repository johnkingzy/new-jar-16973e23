import { describe, expect, it } from "vitest";
import {
  advancePeriodDate,
  aggregateAdjustmentMoves,
  computeDueItemGap,
  computePeriodSummary,
  computePotLeft,
  computeSpendingRoom,
  suggestShortfallCuts,
} from "./jar-planning";
import { getPresetById } from "./presets";

/**
 * Reproduces Section 11 of the next-phase plan ("Worked example: biweekly pay pots preset")
 * using only the general planning rules module and the declarative biweekly-pay-pots preset.
 */
describe("Section 11 worked example: biweekly pay pots preset", () => {
  it("configures CAD, America/Vancouver, fortnightly 'Pay', planning on, and person optional", () => {
    const preset = getPresetById("biweekly-pay-pots");
    expect(preset).toBeDefined();
    expect(preset?.planningEnabled).toBe(true);
    expect(preset?.personRequired).toBe(false);
    expect(preset?.cadence).toBe("fortnightly");
    expect(preset?.periodLabel).toBe("Pay");
    expect(preset?.suggestedCurrency).toBe("CAD");
    expect(preset?.suggestedTimezone).toBe("America/Vancouver");
  });

  it("reproduces 25 Dec pay ($5,589.00 total vs $5,350.34 available -> $238.66 shortfall cut on credit card to $1,561.34)", () => {
    const dec25Pots = [
      { potId: "tfsa", potName: "Both TFSAs", thisPay: 54_000, prev: 0, fillPriority: 50 },
      { potId: "life", potName: "Life insurance", thisPay: 16_500, prev: 16_500, fillPriority: 20 },
      { potId: "car", potName: "Car", thisPay: 41_200, prev: 10_700, fillPriority: 30 },
      {
        potId: "cc",
        potName: "Credit-card repayment",
        thisPay: 180_000,
        prev: 0,
        fillPriority: 90,
      },
      { potId: "rent", potName: "Rent", thisPay: 120_000, prev: 120_000, fillPriority: 10 },
    ];

    const potTotals = dec25Pots.map((p) => p.thisPay + p.prev);
    expect(potTotals).toEqual([54_000, 33_000, 51_900, 180_000, 240_000]);

    const grandTotal = potTotals.reduce((a, b) => a + b, 0);
    expect(grandTotal).toBe(558_900); // $5,589.00

    const cashAvailable = 535_034; // $5,350.34
    const shortfall = grandTotal - cashAvailable;
    expect(shortfall).toBe(23_866); // $238.66

    const suggestions = suggestShortfallCuts(
      dec25Pots.map((p) => ({
        potId: p.potId,
        potName: p.potName,
        currentCents: p.thisPay,
        fillPriority: p.fillPriority,
      })),
      shortfall,
    );
    expect(suggestions).toEqual([
      {
        potId: "cc",
        potName: "Credit-card repayment",
        currentCents: 180_000,
        suggestedCutCents: 23_866,
        afterCutCents: 156_134, // $1,561.34
      },
    ]);
  });

  it("advances fortnightly pay dates (25 Dec -> 8 Jan -> 22 Jan) and totals allocations", () => {
    const jan8 = advancePeriodDate("2026-12-25", "fortnightly");
    expect(jan8).toBe("2027-01-08");
    const jan22 = advancePeriodDate(jan8!, "fortnightly");
    expect(jan22).toBe("2027-01-22");

    // 8 Jan: TFSA $705, car $412, bills $1,600, rent $1,200 = $3,917.00
    const jan8Summary = computePeriodSummary(391_700, [
      { plannedCents: 70_500, allocatedCents: 70_500, carriedInCents: 0 },
      { plannedCents: 41_200, allocatedCents: 41_200, carriedInCents: 0 },
      { plannedCents: 160_000, allocatedCents: 160_000, carriedInCents: 0 },
      { plannedCents: 120_000, allocatedCents: 120_000, carriedInCents: 0 },
    ]);
    expect(jan8Summary.totalAllocatedCents).toBe(391_700);
    expect(jan8Summary.leftoverCents).toBe(0);

    // 22 Jan: TFSA $705, car $412, savings $500, Affirm $128, bills $1,100, rent $1,200 = $4,045.00
    const jan22Summary = computePeriodSummary(404_500, [
      { plannedCents: 70_500, allocatedCents: 70_500, carriedInCents: 0 },
      { plannedCents: 41_200, allocatedCents: 41_200, carriedInCents: 0 },
      { plannedCents: 50_000, allocatedCents: 50_000, carriedInCents: 0 },
      { plannedCents: 12_800, allocatedCents: 12_800, carriedInCents: 0 },
      { plannedCents: 110_000, allocatedCents: 110_000, carriedInCents: 0 },
      { plannedCents: 120_000, allocatedCents: 120_000, carriedInCents: 0 },
    ]);
    expect(jan22Summary.totalAllocatedCents).toBe(404_500);
    expect(jan22Summary.leftoverCents).toBe(0);
  });

  it("handles rent borrow restored from savings, card statement due items ($3,348.12), and card spending room ($773.81) with pending separated", () => {
    const moves = aggregateAdjustmentMoves([
      { kind: "borrow", from_pot_id: "rent", to_pot_id: "bills", amount_cents: 40_000 },
      { kind: "restore", from_pot_id: "savings", to_pot_id: "rent", amount_cents: 40_000 },
    ]);
    const rentLeft = computePotLeft({
      carriedInCents: 120_000,
      allocatedCents: 120_000,
      spentPostedCents: 0,
      movedOutCents: moves.movedOut.get("rent") ?? 0,
      movedInCents: moves.movedIn.get("rent") ?? 0,
    });
    expect(rentLeft).toBe(240_000); // Rent fully restored

    // Card statements: $2,793.38 due 11 Jan 2027 + $554.74 due 12 Jan 2027 = $3,348.12
    const combinedStatements = 279_338 + 55_474;
    expect(combinedStatements).toBe(334_812);
    const gap = computeDueItemGap(combinedStatements, 0, 156_134);
    expect(gap.remainingDueCents).toBe(334_812);
    expect(gap.gapCents).toBe(178_678);

    // Card spending room through 20 Jan statement = $773.81 before pending, with pending separated
    const room = computeSpendingRoom({
      plannedSetAsideCents: 156_134,
      postedSpendSinceCloseCents: 78_753,
      pendingSpendCents: 9_500,
    });
    expect(room.beforePendingCents).toBe(77_381); // $773.81
    expect(room.afterPendingCents).toBe(67_881); // $678.81 after pending
  });
});
