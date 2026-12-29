import { describe, expect, it } from "vitest";
import { MCP_TOOL_SPECS, hashIdempotencyPayload } from "./mcp.server";

describe("Phase 6 MCP tool registry and idempotency", () => {
  it("registers all required read, write, import, delete, and confirm tools with proper scopes", () => {
    const byName = new Map(MCP_TOOL_SPECS.map((t) => [t.name, t]));
    const expected: Array<[string, string, boolean]> = [
      ["list_pots", "pots:read", false],
      ["get_pot", "pots:read", false],
      ["list_entries", "pots:read", false],
      ["list_upcoming", "pots:read", false],
      ["list_funding_periods", "pots:read", false],
      ["list_due_items", "pots:read", false],
      ["get_spending_room", "pots:read", false],
      ["list_staged_rows", "pots:read", false],
      ["list_change_requests", "pots:read", false],
      ["get_audit_log", "pots:read", false],
      ["reconcile", "pots:read", false],
      ["create_pot", "pots:write", true],
      ["update_pot", "pots:write", true],
      ["create_entry", "pots:write", true],
      ["update_entry", "pots:write", true],
      ["move_between_jars", "pots:write", true],
      ["create_repeat", "pots:write", true],
      ["update_repeat", "pots:write", true],
      ["stop_repeat", "pots:write", true],
      ["create_funding_period", "pots:write", true],
      ["allocate_period", "pots:write", true],
      ["record_adjustment", "pots:write", true],
      ["upsert_due_item", "pots:write", true],
      ["stage_import", "pots:import", true],
      ["delete_entry", "pots:delete", true],
      ["delete_pot", "pots:delete", true],
      ["restore", "pots:delete", true],
      ["confirm_change", "pots:confirm", true],
      ["reject_change", "pots:confirm", true],
    ];

    for (const [name, scope, mutating] of expected) {
      const spec = byName.get(name);
      expect(spec, `missing MCP tool ${name}`).toBeDefined();
      expect(spec?.scope).toBe(scope);
      expect(spec?.mutating).toBe(mutating);
    }
  });

  it("hashes idempotency payloads deterministically regardless of key order and distinguishes different bodies", () => {
    const a = hashIdempotencyPayload("create_entry", { idempotency_key: "k1", amount_cents: 500 });
    const b = hashIdempotencyPayload("create_entry", { amount_cents: 500, idempotency_key: "k1" });
    const c = hashIdempotencyPayload("create_entry", { idempotency_key: "k1", amount_cents: 600 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
