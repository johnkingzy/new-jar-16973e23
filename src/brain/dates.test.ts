import { describe, expect, it } from "vitest";
import { assertEntryDate, isWeekendIso, resolveRelativeDate } from "./dates";

describe("resolveRelativeDate", () => {
  it("resolves around a Wednesday", () => {
    const today = "2026-09-09";
    expect(resolveRelativeDate("today", today)).toBe("2026-09-09");
    expect(resolveRelativeDate("yesterday", today)).toBe("2026-09-08");
    expect(resolveRelativeDate("this_friday", today)).toBe("2026-09-11");
    expect(resolveRelativeDate("last_friday", today)).toBe("2026-09-04");
    expect(resolveRelativeDate("last_week_start", today)).toBe("2026-08-31");
  });

  it("treats Friday as this_friday and last_friday a week back", () => {
    expect(resolveRelativeDate("this_friday", "2026-09-11")).toBe("2026-09-11");
    expect(resolveRelativeDate("last_friday", "2026-09-11")).toBe("2026-09-04");
  });
});

describe("assertEntryDate", () => {
  it("rejects old years and far-future dates", () => {
    expect(() => assertEntryDate("1999-01-01", "2026-09-09")).toThrow();
    expect(() => assertEntryDate("2028-01-01", "2026-09-09")).toThrow();
    expect(assertEntryDate("2026-09-10", "2026-09-09")).toBe("2026-09-10");
  });
});

describe("isWeekendIso", () => {
  it("marks Saturday and Sunday", () => {
    expect(isWeekendIso("2026-09-12")).toBe(true);
    expect(isWeekendIso("2026-09-13")).toBe(true);
    expect(isWeekendIso("2026-09-09")).toBe(false);
  });
});
