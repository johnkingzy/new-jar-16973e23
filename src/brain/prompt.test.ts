import { describe, expect, it, vi } from "vitest";
import { brainVoice } from "./prompt";
import { buildSystemPrompt } from "./prompt.server";
import type { BrainContext } from "./access.server";

vi.mock("./tools.server", () => ({
  listPeopleRows: vi.fn().mockResolvedValue([
    { id: "person-1", name: "Kingsley", archived: false, pot_id: "pot-1" },
    { id: "person-2", name: "Habeebah", archived: false, pot_id: "pot-1" },
  ]),
}));

describe("brainVoice", () => {
  it("sounds like the glass, not a helpdesk", () => {
    const text = brainVoice("$").join("\n");
    expect(text).toContain("Sam took $45 Friday");
    expect(text).toContain("Next out Friday · Sam");
    expect(text).toContain("$82 left this month");
    expect(text).not.toMatch(/\u2014|\u2013| - /);
  });
});

describe("buildSystemPrompt", () => {
  it("includes canonical JSON context and unit/entity directives", async () => {
    const ctx: BrainContext = {
      userId: "user-1",
      token: "tok-1",
      resolved: {
        link: {
          id: "link-1",
          pot_id: "pot-1",
          token_hash: "hash-1",
          label: null,
          role: "owner",
          allowed_person_ids: [],
          revoked: false,
        },
        pot: {
          id: "pot-1",
          name: "Main Household",
          currency: "USD",
          currency_symbol: "$",
          parent_pot_id: null,
        },
        ownerUserId: "user-1",
      },
      scope: {
        id: "pot-1",
        name: "Main Household",
        currency: "USD",
        currency_symbol: "$",
        parent_pot_id: null,
      },
      tree: [
        {
          id: "pot-1",
          name: "Main Household",
          currency: "USD",
          currency_symbol: "$",
          owner_user_id: "user-1",
          parent_pot_id: null,
          created_at: "2026-01-01",
        },
        {
          id: "pot-2",
          name: "Solomon Family",
          currency: "USD",
          currency_symbol: "$",
          owner_user_id: "user-1",
          parent_pot_id: "pot-1",
          created_at: "2026-01-01",
        },
      ],
      brain: {
        id: "brain-1",
        pot_id: "pot-1",
        xai_collection_id: "coll-1",
        disabled_at: null,
      },
      linkTreeIds: ["pot-1", "pot-2"],
      subtreeIds: new Set(["pot-1", "pot-2"]),
      subtreeBrainIds: ["brain-1"],
    };

    const prompt = await buildSystemPrompt(ctx);
    expect(prompt).toContain("Jar Context (Canonical IDs):");
    expect(prompt).toContain('"name": "Main Household"');
    expect(prompt).toContain('"name": "Solomon Family"');
    expect(prompt).toContain('"name": "Kingsley"');
    expect(prompt).toContain("Entity mapping: Always map person names");
    expect(prompt).toContain("Unit handshake: Tool results use integer minor units");
  });
});
