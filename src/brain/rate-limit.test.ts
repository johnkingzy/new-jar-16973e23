import { describe, expect, it } from "vitest";
import { rateWindowStart } from "./rate-limit.server";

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
