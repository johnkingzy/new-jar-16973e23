import { describe, expect, it } from "vitest";
import {
  assertReviewConfirmReady,
  buildCrossUploadDedupKey,
  suggestPotFromMerchantRules,
} from "./imports.server";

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
    expect(a).toMatch(/^[a-f0-9]{64}\|visa-1234$/);
  });

  it("gives the same charge on two accounts different stored keys", () => {
    const visa = buildCrossUploadDedupKey({
      account_ref: "Visa-1234",
      date: "2026-12-25",
      amount_cents: 4500,
      direction: "out",
      merchant: "Grocery Mart",
    });
    const amex = buildCrossUploadDedupKey({
      account_ref: "Amex-9999",
      date: "2026-12-25",
      amount_cents: 4500,
      direction: "out",
      merchant: "Grocery Mart",
    });
    expect(visa).not.toBe(amex);
  });

  it("refuses a bulk confirm before booking when a later row has a person outside the jar", () => {
    expect(() =>
      assertReviewConfirmReady({
        facts: [
          { id: "fact-1", person_id: "person-1", target_pot_id: "pot-1" },
          { id: "fact-2", person_id: "person-missing", target_pot_id: "pot-1" },
        ],
        personRequired: true,
        treePotIds: ["pot-1"],
        validPersonIds: ["person-1"],
      }),
    ).toThrow(/person isn't in this jar/);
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
