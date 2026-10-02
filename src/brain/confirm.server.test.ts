import { describe, expect, it } from "vitest";
import {
  confirmAllocation,
  confirmChange,
  confirmFacts,
  dismissFacts,
  patchFact,
} from "./confirm.server";
import type { BrainContext } from "./access.server";

function createMockContext(role: "owner" | "editor" | "scoped_editor" | "viewer" = "viewer"): BrainContext {
  return {
    userId: "user-1",
    token: "tok-1",
    resolved: {
      link: {
        id: "link-1",
        pot_id: "pot-1",
        token_hash: "hash-1",
        label: null,
        role,
        allowed_person_ids: ["person-1"],
        revoked: false,
      },
      pot: {
        id: "pot-1",
        name: "Household",
        currency: "USD",
        currency_symbol: "$",
        parent_pot_id: null,
      },
      ownerUserId: "user-1",
    },
    scope: {
      id: "pot-1",
      name: "Household",
      currency: "USD",
      currency_symbol: "$",
      parent_pot_id: null,
    },
    tree: [
      {
        id: "pot-1",
        name: "Household",
        currency: "USD",
        currency_symbol: "$",
        owner_user_id: "user-1",
        parent_pot_id: null,
        created_at: "2026-01-01",
      },
    ],
    brain: {
      id: "brain-1",
      pot_id: "pot-1",
      xai_collection_id: "coll-1",
      disabled_at: null,
    },
    linkTreeIds: ["pot-1"],
    subtreeIds: new Set(["pot-1"]),
    subtreeBrainIds: ["brain-1"],
  };
}

describe("confirm.server - permission checks", () => {
  it("rejects confirmFacts when role is viewer", async () => {
    const ctx = createMockContext("viewer");
    await expect(confirmFacts(ctx, { factIds: ["f1"] })).rejects.toThrow(
      "Not allowed to add entries",
    );
  });

  it("rejects dismissFacts when role is viewer", async () => {
    const ctx = createMockContext("viewer");
    await expect(dismissFacts(ctx, ["f1"])).rejects.toThrow("Not allowed to add entries");
  });

  it("rejects patchFact when role is viewer", async () => {
    const ctx = createMockContext("viewer");
    await expect(patchFact(ctx, { factId: "f1" })).rejects.toThrow("Not allowed to add entries");
  });

  it("rejects confirmChange when role is viewer", async () => {
    const ctx = createMockContext("viewer");
    await expect(
      confirmChange(ctx, {
        proposalId: "11111111-1111-4111-8111-111111111111",
        kind: "delete_entry",
        entry_id: "22222222-2222-4222-8222-222222222222",
        pot_id: "33333333-3333-4333-8333-333333333333",
        before: {
          amount: 100,
          entry_date: "2026-09-01",
          note: null,
          person_id: null,
          direction: "out",
          is_transfer: false,
        },
        summary: "Remove it.",
      }),
    ).rejects.toThrow("Not allowed to change the jar");
  });

  it("rejects confirmAllocation when role is not owner or editor", async () => {
    const scopedCtx = createMockContext("scoped_editor");
    await expect(
      confirmAllocation(scopedCtx, {
        toPotId: "pot-2",
        amountMajor: 100,
        entryDate: "2026-09-01",
      }),
    ).rejects.toThrow("Not allowed to move money between jars");

    const viewerCtx = createMockContext("viewer");
    await expect(
      confirmAllocation(viewerCtx, {
        toPotId: "pot-2",
        amountMajor: 100,
        entryDate: "2026-09-01",
      }),
    ).rejects.toThrow("Not allowed to move money between jars");
  });
});
