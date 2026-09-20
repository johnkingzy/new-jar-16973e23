import { describe, expect, it, vi } from "vitest";
import { buildJarTools } from "./tools.server";
import type { BrainContext } from "./access.server";

function createMockContext(role: "owner" | "editor" | "scoped_editor" | "viewer" = "owner"): BrainContext {
  return {
    userId: "user-1",
    token: "tok-1",
    resolved: {
      link: {
        id: "link-1",
        pot_id: "pot-1",
        role,
        allowed_person_ids: ["person-1"],
        revoked: false,
      },
      pot: {
        id: "pot-1",
        name: "Household",
        currency: "USD",
        currency_symbol: "$",
        owner_user_id: "user-1",
        parent_pot_id: null,
        created_at: "2026-01-01",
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
      {
        id: "pot-2",
        name: "Groceries",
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
  };
}

describe("tools.server - buildJarTools", () => {
  it("provides read and write tools for owner", () => {
    const ctx = createMockContext("owner");
    const tools = buildJarTools(ctx);

    expect(tools.query_ledger).toBeDefined();
    expect(tools.query_facts).toBeDefined();
    expect(tools.get_totals).toBeDefined();
    expect(tools.list_people).toBeDefined();
    expect(tools.list_sub_jars).toBeDefined();
    expect(tools.list_upcoming).toBeDefined();
    expect(tools.search_documents).toBeDefined();
    expect(tools.propose_entries).toBeDefined();
    expect(tools.propose_allocation).toBeDefined();
    expect(tools.propose_edit_entry).toBeDefined();
    expect(tools.propose_delete_entry).toBeDefined();
    expect(tools.propose_edit_repeat).toBeDefined();
    expect(tools.propose_create_repeat).toBeDefined();
    expect(tools.propose_cancel_repeat).toBeDefined();
  });

  it("omits write and proposal tools for viewer", () => {
    const ctx = createMockContext("viewer");
    const tools = buildJarTools(ctx);

    expect(tools.query_ledger).toBeDefined();
    expect(tools.query_facts).toBeDefined();
    expect(tools.get_totals).toBeDefined();
    expect(tools.list_people).toBeDefined();
    expect(tools.list_sub_jars).toBeDefined();
    expect(tools.list_upcoming).toBeDefined();
    expect(tools.search_documents).toBeDefined();

    // Write tools must NOT exist for viewer
    expect((tools as Record<string, unknown>).propose_entries).toBeUndefined();
    expect((tools as Record<string, unknown>).propose_allocation).toBeUndefined();
    expect((tools as Record<string, unknown>).propose_edit_entry).toBeUndefined();
    expect((tools as Record<string, unknown>).propose_delete_entry).toBeUndefined();
    expect((tools as Record<string, unknown>).propose_edit_repeat).toBeUndefined();
    expect((tools as Record<string, unknown>).propose_create_repeat).toBeUndefined();
    expect((tools as Record<string, unknown>).propose_cancel_repeat).toBeUndefined();
  });

  it("includes clear major units documentation in propose_entries schema", () => {
    const ctx = createMockContext("owner");
    const tools = buildJarTools(ctx);
    const proposeTool = tools.propose_entries;
    expect(proposeTool).toBeDefined();

    const shape = (proposeTool?.inputSchema as any).shape;
    expect(shape.new_entry).toBeDefined();
    const newEntryShape = shape.new_entry._def.innerType.shape;
    expect(newEntryShape.amount.description).toContain("MAJOR currency units");
  });
});
