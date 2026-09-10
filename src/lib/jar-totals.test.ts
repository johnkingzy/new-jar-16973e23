import { describe, expect, it } from "vitest";
import { collectSubtreeIds, computeJarTotals, toMinorUnits } from "./jar-totals";

const today = "2026-09-09";

const household = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const cleaner = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const trip = "cccccccc-cccc-cccc-cccc-cccccccccccc";

const tree = [
  { id: household, parent_pot_id: null },
  { id: cleaner, parent_pot_id: household },
  { id: trip, parent_pot_id: household },
];

describe("toMinorUnits", () => {
  it("stores composer 45 as 4500 on a USD jar", () => {
    expect(toMinorUnits(45)).toBe(4500);
  });
});

describe("collectSubtreeIds", () => {
  it("includes the open jar and descendants, never a parent", () => {
    const fromHousehold = collectSubtreeIds(tree, household);
    expect(fromHousehold).toEqual(new Set([household, cleaner, trip]));

    const fromCleaner = collectSubtreeIds(tree, cleaner);
    expect(fromCleaner).toEqual(new Set([cleaner]));
    expect(fromCleaner.has(household)).toBe(false);
  });
});

describe("computeJarTotals", () => {
  it("matches the getPotData own vs rollup rules", () => {
    const entries = [
      {
        pot_id: household,
        direction: "in" as const,
        amount: 10_000,
        entry_date: today,
        transfer_pot_id: null,
      },
      {
        pot_id: cleaner,
        direction: "out" as const,
        amount: 4_500,
        entry_date: today,
        transfer_pot_id: null,
      },
      // Internal shuffle: out of household, into trip.
      {
        pot_id: household,
        direction: "out" as const,
        amount: 2_000,
        entry_date: today,
        transfer_pot_id: trip,
      },
      {
        pot_id: trip,
        direction: "in" as const,
        amount: 2_000,
        entry_date: today,
        transfer_pot_id: household,
      },
      // Future-dated: not on the glass.
      {
        pot_id: household,
        direction: "out" as const,
        amount: 9_999,
        entry_date: "2026-09-20",
        transfer_pot_id: null,
      },
    ];

    const subtreeIds = collectSubtreeIds(tree, household);
    const { own, totals } = computeJarTotals(household, subtreeIds, entries, today);

    // Household own: +10000 in, -2000 allocated out.
    expect(own).toEqual({ in: 10_000, out: 2_000, balance: 8_000 });
    // Rollup drops the internal pair, keeps the cleaner spend.
    expect(totals).toEqual({ in: 10_000, out: 4_500, balance: 5_500 });
  });

  it("scopes to a sub-jar without parent money", () => {
    const entries = [
      {
        pot_id: household,
        direction: "in" as const,
        amount: 10_000,
        entry_date: today,
        transfer_pot_id: null,
      },
      {
        pot_id: cleaner,
        direction: "out" as const,
        amount: 4_500,
        entry_date: today,
        transfer_pot_id: null,
      },
    ];

    const subtreeIds = collectSubtreeIds(tree, cleaner);
    const { own, totals } = computeJarTotals(cleaner, subtreeIds, entries, today);
    expect(own).toEqual({ in: 0, out: 4_500, balance: -4_500 });
    expect(totals).toEqual(own);
  });
});
