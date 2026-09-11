import { describe, expect, it } from "vitest";
import { fallbackThreadTitle, sanitizeThreadTitle } from "./titles";

describe("fallbackThreadTitle", () => {
  it("keeps a short question", () => {
    expect(fallbackThreadTitle("What's in the jar?")).toBe("What's in the jar?");
  });

  it("trims a long first line", () => {
    const title = fallbackThreadTitle(
      "Can you fix the August Intuit charge that got booked as two small rows instead of one",
    );
    expect(title.length).toBeLessThanOrEqual(48);
    expect(title.startsWith("Can you fix")).toBe(true);
  });
});

describe("sanitizeThreadTitle", () => {
  it("strips quotes and a trailing period", () => {
    expect(sanitizeThreadTitle('"August Intuit charge."')).toBe("August Intuit charge");
  });

  it("rejects empty leftovers", () => {
    expect(sanitizeThreadTitle('""')).toBeNull();
  });
});
