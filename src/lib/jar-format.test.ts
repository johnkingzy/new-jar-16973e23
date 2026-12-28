import { describe, expect, it } from "vitest";
import { glassFill, heldShare, isValidTimeZone, settledEntries, todayISO } from "./jar-format";

describe("heldShare", () => {
  it("returns null when nothing has come in", () => {
    expect(heldShare(0, 0)).toBeNull();
  });

  it("is the share of inflow still in the jar", () => {
    expect(heldShare(5_500, 10_000)).toBeCloseTo(55);
    expect(heldShare(-200, 10_000)).toBe(0);
    expect(heldShare(12_000, 10_000)).toBe(100);
  });
});

describe("glassFill", () => {
  it("stays near empty when the jar is overdrawn", () => {
    expect(glassFill(-500, 10_000)).toBe(6);
  });

  it("uses a target when one is set, otherwise the inflow", () => {
    expect(glassFill(2_500, 10_000, 5_000)).toBe(50);
    expect(glassFill(5_500, 10_000)).toBeCloseTo(55);
  });

  it("keeps a sliver when a little money remains", () => {
    expect(glassFill(100, 10_000)).toBe(8);
  });

  it("does not pretend a lone balance has a scale", () => {
    expect(glassFill(4_000, 0)).toBe(36);
  });
});

describe("timezone-aware todayISO", () => {
  it("resolves dates across UTC, America/Vancouver, and Asia/Tokyo around UTC midnight", () => {
    // 2026-12-26 02:30 UTC is still Dec 25 in Vancouver (UTC-8) and Dec 26 in Tokyo (UTC+9).
    const instant = new Date("2026-12-26T02:30:00.000Z");
    expect(todayISO("UTC", instant)).toBe("2026-12-26");
    expect(todayISO("America/Vancouver", instant)).toBe("2026-12-25");
    expect(todayISO("Asia/Tokyo", instant)).toBe("2026-12-26");
  });

  it("falls back to UTC for invalid timezones and validates IANA names", () => {
    const instant = new Date("2026-12-26T02:30:00.000Z");
    expect(isValidTimeZone("America/Vancouver")).toBe(true);
    expect(isValidTimeZone("Not/A_Zone")).toBe(false);
    expect(todayISO("Not/A_Zone", instant)).toBe("2026-12-26");
  });

  it("filters settledEntries against the supplied jar today date", () => {
    const entries = [
      { id: "1", direction: "in" as const, amount: 1000, person_id: null, entry_date: "2026-12-26", note: null },
      { id: "2", direction: "out" as const, amount: 500, person_id: null, entry_date: "2026-12-25", note: null },
    ];
    expect(settledEntries(entries, "2026-12-25").map((e) => e.id)).toEqual(["2"]);
    expect(settledEntries(entries, "2026-12-26").map((e) => e.id)).toEqual(["1", "2"]);
  });
});
