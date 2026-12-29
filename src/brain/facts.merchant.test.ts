import { describe, expect, it } from "vitest";
import { normalizeMerchant, uploadDedupKey } from "./facts.server";

describe("normalizeMerchant", () => {
  it("collapses descriptors", () => {
    expect(normalizeMerchant("SQ *UBER EATS")).toBe("sq uber eats");
    expect(normalizeMerchant("The Cleaner")).toBe("cleaner");
  });
});

describe("uploadDedupKey", () => {
  it("treats two same-day Ubers as different when occurrence differs", () => {
    const base = {
      sourceId: "src",
      entryDate: "2026-03-12",
      amountMinor: 1240,
      direction: "out" as const,
      merchant: "Uber",
    };
    expect(uploadDedupKey({ ...base, occurrence: 0 })).not.toBe(
      uploadDedupKey({ ...base, occurrence: 1 }),
    );
  });

  it("deduplicates the same transaction across different upload sources", () => {
    const base = {
      entryDate: "2026-03-12",
      amountMinor: 1240,
      direction: "out" as const,
      merchant: "Uber",
      sameRowIndex: 0,
    };
    expect(uploadDedupKey({ ...base, sourceId: "upload-1" })).toBe(
      uploadDedupKey({ ...base, sourceId: "upload-2" }),
    );
  });
});
