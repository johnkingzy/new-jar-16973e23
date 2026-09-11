import { describe, expect, it } from "vitest";
import { formatChatWhen } from "./chat-time";

const now = new Date("2026-09-10T18:00:00");

describe("formatChatWhen", () => {
  it("says just now for the last half minute", () => {
    expect(formatChatWhen("2026-09-10T17:59:30", now)).toBe("Just now");
  });

  it("uses the clock for earlier today", () => {
    const stamp = formatChatWhen("2026-09-10T09:05:00", now);
    expect(stamp).toMatch(/9:05/);
  });

  it("labels yesterday", () => {
    const stamp = formatChatWhen("2026-09-09T21:15:00", now);
    expect(stamp.startsWith("Yesterday")).toBe(true);
  });

  it("drops the year inside this year", () => {
    const stamp = formatChatWhen("2026-03-02T12:00:00", now);
    expect(stamp).toContain("Mar");
    expect(stamp).not.toContain("2026");
  });
});
