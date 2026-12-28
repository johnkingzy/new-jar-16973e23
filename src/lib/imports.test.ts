import { describe, expect, it } from "vitest";
import { buildCrossUploadDedupKey, suggestPotFromMerchantRules } from "./imports.server";

describe("Phase 5 cross-upload deduplication and merchant rules", () => {
  it("prefers external_id over fingerprint for cross-upload dedup", () => {
    const a = buildCrossUploadDedupKey({
      external_id: "tx-991",
      date: "2026-12-25",
      amount_cents: 4500,
      direction: "out",
      merchant: "Cafe",
    });
    const b = buildCrossUploadDedupKey({
      external_id: "tx-991",
      date: "2026-12-26",
      amount_cents: 4500,
      direction: "out",
      merchant: "CAFE #2",
    });
    expect(a).toBe("ext:tx-991");
    expect(a).toBe(b);
  });

  it("produces stable fingerprints across uploads when external_id is absent", () => {
    const a = buildCrossUploadDedupKey({
      account_ref: "Visa-1234",
      date: "2026-12-25",
      amount_cents: 4500,
      direction: "out",
      merchant: "  Grocery   Mart ",
    });
    const b = buildCrossUploadDedupKey({
      account_ref: "visa-1234",
      date: "2026-12-25",
      amount_cents: 4500,
      direction: "out",
      merchant: "grocery mart",
    });
    expect(a).toBe(b);
    expect(a.startsWith("fp:")).toBe(true);
  });

  it("matches merchant pot suggestion rules case-insensitively", () => {
    const rules = [
      { merchant_pattern: "shell", target_pot_id: "pot-car" },
      { merchant_pattern: "netflix", target_pot_id: "pot-bills" },
    ];
    expect(suggestPotFromMerchantRules("SHELL OIL #412", rules)).toBe("pot-car");
    expect(suggestPotFromMerchantRules("Unknown Shop", rules)).toBeNull();
  });
});
