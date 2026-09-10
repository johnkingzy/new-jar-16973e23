import { describe, expect, it } from "vitest";
import { RATE_LIMITS, rateWindowStart } from "./rate-limit.server";

describe("RATE_LIMITS", () => {
  it("keeps 30 chat turns an hour and 10 uploads a day", () => {
    expect(RATE_LIMITS.chat).toBe(30);
    expect(RATE_LIMITS.upload).toBe(10);
  });
});

describe("rateWindowStart", () => {
  it("buckets chat to the UTC hour", () => {
    const now = new Date("2026-09-09T21:37:12.000Z");
    expect(rateWindowStart("chat", now)).toBe("2026-09-09T21:00:00.000Z");
    expect(rateWindowStart("search", now)).toBe("2026-09-09T21:00:00.000Z");
    expect(rateWindowStart("ingest", now)).toBe("2026-09-09T21:00:00.000Z");
  });

  it("buckets uploads to the UTC day", () => {
    const now = new Date("2026-09-09T21:37:12.000Z");
    expect(rateWindowStart("upload", now)).toBe("2026-09-09T00:00:00.000Z");
  });
});
