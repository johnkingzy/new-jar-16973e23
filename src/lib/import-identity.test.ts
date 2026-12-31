import { describe, expect, it } from "vitest";
import { uploadDedupKey } from "@/brain/facts.server";
import { dedupLookupKeys, storedTransactionKey } from "./import-dedup";
import { buildCrossUploadDedupKey } from "./imports.server";

describe("upload and integration identity", () => {
  it("still matches an upload to an integration row for the same transaction", () => {
    const upload = uploadDedupKey({
      entryDate: "2026-03-12",
      amountMinor: 1240,
      direction: "out",
      merchant: "Uber",
    });
    const integrationKeys = dedupLookupKeys({
      date: "2026-03-12",
      amountCents: 1240,
      direction: "out",
      merchant: "UBER",
      accountRef: "Visa-1234",
    });
    expect(integrationKeys).toContain(upload);
  });

  it("stores an account-qualified key for an integration row that names an account", () => {
    const integration = buildCrossUploadDedupKey({
      date: "2026-03-12",
      amount_cents: 1240,
      direction: "out",
      merchant: "UBER",
      account_ref: "Visa-1234",
    });
    expect(integration).toBe(
      storedTransactionKey({
        date: "2026-03-12",
        amountCents: 1240,
        direction: "out",
        merchant: "UBER",
        accountRef: "Visa-1234",
      }),
    );
  });
});
