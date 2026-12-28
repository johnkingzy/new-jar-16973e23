import crypto from "crypto";
import { getDb } from "./cf-env.server";
import {
  mapAuditLog,
  mapBrainFact,
  mapChangeRequest,
  mapEntry,
  mapRecurring,
  placeholders,
  type RawRow,
} from "@/db/mappers";
import type { ApiTokenScope, ChangeRequestRow, Json } from "@/db/types";
import type { AuthenticatedApiToken } from "./api-tokens.server";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { stageIntegrationImport } from "./imports.server";
import { todayISO } from "./jar-format";
import { getJarSettings } from "./jar-settings.server";
import { collectSubtreeIds, computeJarTotals, computePotNodeStats } from "./jar-totals";
import { buildUpcoming } from "./jar-upcoming";
import {
  allocateFundingPeriod,
  createFundingPeriod,
  getPlanningData,
  recordBorrow,
  recordCut,
  recordRestore,
  upsertDueItem,
  upsertPotPlan,
} from "./planning.server";
import { allocateToSubJar, createSubJar, deleteSubJar, renameSubJar } from "./pot-jars.server";
import {
  cancelRecurring,
  createEntry,
  deleteEntry,
  updateEntry,
  updateRecurring,
} from "./pot-ledger.server";
import { generateToken, hashToken, loadSubtree, resolveLink } from "./pot-scope.server";
import { toRecurringRule } from "./pot-types";
import { restoreDeleteGroup } from "./soft-delete.server";

const MCP_RATE_LIMIT_PER_HOUR = 120;

export interface McpToolSpec {
  name: string;
  scope: ApiTokenScope;
  mutating: boolean;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOL_SPECS: readonly McpToolSpec[] = [
  // Read tools (pots:read)
  {
    name: "list_pots",
    scope: "pots:read",
    mutating: false,
    description: "List the top jar and all sub-jars with settled balances and optional plans.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_pot",
    scope: "pots:read",
    mutating: false,
    description: "Get one pot's balance and (if planning is on) planned, carried, allocated, spent, and left.",
    inputSchema: { type: "object", properties: { pot_id: { type: "string" } } },
  },
  {
    name: "list_entries",
    scope: "pots:read",
    mutating: false,
    description: "List ledger entries with optional filters (pot_id, date_from, date_to, direction, state, include_deleted).",
    inputSchema: {
      type: "object",
      properties: {
        pot_id: { type: "string" },
        date_from: { type: "string" },
        date_to: { type: "string" },
        direction: { type: "string", enum: ["in", "out"] },
        state: { type: "string", enum: ["pending", "posted", "void", "matched"] },
        include_deleted: { type: "boolean" },
        limit: { type: "integer" },
      },
    },
  },
  {
    name: "list_upcoming",
    scope: "pots:read",
    mutating: false,
    description: "List upcoming recurring rules and future-dated entries.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_funding_periods",
    scope: "pots:read",
    mutating: false,
    description: "List funding periods and allocations (when planning is enabled).",
    inputSchema: { type: "object", properties: { period_id: { type: "string" } } },
  },
  {
    name: "list_due_items",
    scope: "pots:read",
    mutating: false,
    description: "List due items (statements, bills, invoices) and funding gaps.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_spending_room",
    scope: "pots:read",
    mutating: false,
    description: "Get spending room before and after pending for pots with due items.",
    inputSchema: { type: "object", properties: { pot_id: { type: "string" } } },
  },
  {
    name: "list_staged_rows",
    scope: "pots:read",
    mutating: false,
    description: "List pending staged rows waiting in the review queue.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_change_requests",
    scope: "pots:read",
    mutating: false,
    description: "List MCP change requests and their statuses.",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string", enum: ["pending", "confirmed", "rejected", "expired"] } },
    },
  },
  {
    name: "get_audit_log",
    scope: "pots:read",
    mutating: false,
    description: "Read recent audit log entries for this jar.",
    inputSchema: { type: "object", properties: { limit: { type: "integer" } } },
  },
  {
    name: "reconcile",
    scope: "pots:read",
    mutating: false,
    description: "Compare jar pot balances against external balances supplied by the caller.",
    inputSchema: {
      type: "object",
      required: ["balances"],
      properties: {
        balances: {
          type: "array",
          items: {
            type: "object",
            required: ["pot_id", "external_cents"],
            properties: {
              pot_id: { type: "string" },
              external_cents: { type: "integer" },
            },
          },
        },
      },
    },
  },

  // Write tools (pots:write — all stage a change_request for review)
  {
    name: "create_pot",
    scope: "pots:write",
    mutating: true,
    description: "Stage creating a new sub-jar (and optional plan fields) for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "name"],
      properties: {
        idempotency_key: { type: "string" },
        parent_pot_id: { type: "string" },
        name: { type: "string" },
        planned_cents: { type: "integer" },
      },
    },
  },
  {
    name: "update_pot",
    scope: "pots:write",
    mutating: true,
    description: "Stage renaming a sub-jar or updating its pot_plan fields for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "pot_id"],
      properties: {
        idempotency_key: { type: "string" },
        pot_id: { type: "string" },
        name: { type: "string" },
        planned_cents: { type: "integer" },
        carry_rule: { type: "string", enum: ["add_on_top", "carry_none", "refill_up_to"] },
        fill_priority: { type: "integer" },
      },
    },
  },
  {
    name: "create_entry",
    scope: "pots:write",
    mutating: true,
    description: "Stage creating a ledger entry for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "direction", "amount_cents", "entry_date"],
      properties: {
        idempotency_key: { type: "string" },
        pot_id: { type: "string" },
        direction: { type: "string", enum: ["in", "out"] },
        amount_cents: { type: "integer" },
        entry_date: { type: "string" },
        person_id: { type: "string" },
        note: { type: "string" },
      },
    },
  },
  {
    name: "update_entry",
    scope: "pots:write",
    mutating: true,
    description: "Stage editing an existing ledger entry for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "entry_id"],
      properties: {
        idempotency_key: { type: "string" },
        entry_id: { type: "string" },
        pot_id: { type: "string" },
        amount_cents: { type: "integer" },
        entry_date: { type: "string" },
        note: { type: "string" },
      },
    },
  },
  {
    name: "move_between_jars",
    scope: "pots:write",
    mutating: true,
    description: "Stage moving money between a jar and its direct sub-jar for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "to_pot_id", "amount_cents", "entry_date"],
      properties: {
        idempotency_key: { type: "string" },
        from_pot_id: { type: "string" },
        to_pot_id: { type: "string" },
        direction: { type: "string", enum: ["in", "out"] },
        amount_cents: { type: "integer" },
        entry_date: { type: "string" },
        note: { type: "string" },
      },
    },
  },
  {
    name: "create_repeat",
    scope: "pots:write",
    mutating: true,
    description: "Stage creating a recurring rule for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "direction", "amount_cents", "entry_date", "frequency"],
      properties: {
        idempotency_key: { type: "string" },
        pot_id: { type: "string" },
        direction: { type: "string", enum: ["in", "out"] },
        amount_cents: { type: "integer" },
        entry_date: { type: "string" },
        frequency: { type: "string", enum: ["weekly", "fortnightly", "monthly", "quarterly", "yearly"] },
        person_id: { type: "string" },
        note: { type: "string" },
        end_date: { type: "string" },
      },
    },
  },
  {
    name: "update_repeat",
    scope: "pots:write",
    mutating: true,
    description: "Stage updating an existing recurring rule for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "rule_id"],
      properties: {
        idempotency_key: { type: "string" },
        rule_id: { type: "string" },
        amount_cents: { type: "integer" },
        next_date: { type: "string" },
        frequency: { type: "string" },
        paused: { type: "boolean" },
        note: { type: "string" },
      },
    },
  },
  {
    name: "stop_repeat",
    scope: "pots:write",
    mutating: true,
    description: "Stage stopping (soft-deleting) a recurring rule for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "rule_id"],
      properties: { idempotency_key: { type: "string" }, rule_id: { type: "string" } },
    },
  },
  {
    name: "create_funding_period",
    scope: "pots:write",
    mutating: true,
    description: "Stage creating a funding period for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "period_date", "expected_cents"],
      properties: {
        idempotency_key: { type: "string" },
        period_date: { type: "string" },
        expected_cents: { type: "integer" },
        actual_cents: { type: "integer" },
        cadence: { type: "string" },
        label: { type: "string" },
      },
    },
  },
  {
    name: "allocate_period",
    scope: "pots:write",
    mutating: true,
    description: "Stage funding period allocations for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "period_id", "lines"],
      properties: {
        idempotency_key: { type: "string" },
        period_id: { type: "string" },
        actual_cents: { type: "integer" },
        lines: { type: "array" },
      },
    },
  },
  {
    name: "record_adjustment",
    scope: "pots:write",
    mutating: true,
    description: "Stage a shortfall cut, sibling borrow, or borrow restore for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "kind", "period_id"],
      properties: {
        idempotency_key: { type: "string" },
        kind: { type: "string", enum: ["cut", "borrow", "restore"] },
        period_id: { type: "string" },
        pot_id: { type: "string" },
        from_pot_id: { type: "string" },
        to_pot_id: { type: "string" },
        new_allocated_cents: { type: "integer" },
        amount_cents: { type: "integer" },
        borrow_adjustment_id: { type: "string" },
        restore_by: { type: "string" },
        reason: { type: "string" },
      },
    },
  },
  {
    name: "upsert_due_item",
    scope: "pots:write",
    mutating: true,
    description: "Stage creating or updating a due item (statement, bill, invoice) for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "pot_id", "label", "due_date", "due_cents"],
      properties: {
        idempotency_key: { type: "string" },
        id: { type: "string" },
        pot_id: { type: "string" },
        kind: { type: "string", enum: ["statement", "bill", "invoice", "other"] },
        label: { type: "string" },
        close_date: { type: "string" },
        due_date: { type: "string" },
        due_cents: { type: "integer" },
        paid_cents: { type: "integer" },
      },
    },
  },

  // Import tool (pots:import)
  {
    name: "stage_import",
    scope: "pots:import",
    mutating: true,
    description: "Stage imported transaction rows into the review queue (never posts directly to the ledger).",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "rows"],
      properties: {
        idempotency_key: { type: "string" },
        batch_label: { type: "string" },
        rows: { type: "array" },
      },
    },
  },

  // Delete & Restore tools (pots:delete — confirm: true only stages the request; human confirmation still required)
  {
    name: "delete_entry",
    scope: "pots:delete",
    mutating: true,
    description:
      "Stage a soft delete for a ledger entry. Requires confirm: true to stage the request; applied only after review confirmation (or confirm_change with pots:confirm).",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "entry_id", "confirm"],
      properties: {
        idempotency_key: { type: "string" },
        entry_id: { type: "string" },
        pot_id: { type: "string" },
        confirm: { type: "boolean" },
      },
    },
  },
  {
    name: "delete_pot",
    scope: "pots:delete",
    mutating: true,
    description:
      "Stage a soft delete for a sub-jar. Requires confirm: true to stage the request; applied only after review confirmation (or confirm_change with pots:confirm).",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "pot_id", "confirm"],
      properties: {
        idempotency_key: { type: "string" },
        pot_id: { type: "string" },
        confirm: { type: "boolean" },
      },
    },
  },
  {
    name: "restore",
    scope: "pots:delete",
    mutating: true,
    description: "Stage restoring a soft-deleted group within the 30-day window for review.",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "delete_group"],
      properties: { idempotency_key: { type: "string" }, delete_group: { type: "string" } },
    },
  },

  // Confirm tools (pots:confirm — off by default)
  {
    name: "confirm_change",
    scope: "pots:confirm",
    mutating: true,
    description: "Confirm and apply a pending change request (requires pots:confirm scope).",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "change_request_id"],
      properties: { idempotency_key: { type: "string" }, change_request_id: { type: "string" } },
    },
  },
  {
    name: "reject_change",
    scope: "pots:confirm",
    mutating: true,
    description: "Reject a pending change request (requires pots:confirm scope).",
    inputSchema: {
      type: "object",
      required: ["idempotency_key", "change_request_id"],
      properties: { idempotency_key: { type: "string" }, change_request_id: { type: "string" } },
    },
  },
];

export function hashIdempotencyPayload(tool: string, args: Record<string, unknown>): string {
  const canonical = JSON.stringify({ tool, args });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

async function assertMcpRateLimit(tokenId: string): Promise<void> {
  const db = await getDb();
  const now = new Date();
  const windowStart = `${now.toISOString().slice(0, 13)}:00:00Z`;
  const row = await db
    .prepare(
      `INSERT INTO api_rate_windows (token_id, window_start, count)
       VALUES (?, ?, 1)
       ON CONFLICT(token_id, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(tokenId, windowStart)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > MCP_RATE_LIMIT_PER_HOUR) {
    throw new Error("Rate limit exceeded for this API token");
  }
}

/**
 * Mints a short-lived ephemeral owner share link only for executing an already-authorized
 * owner-approved change request through the standard server functions, then revokes it immediately.
 */
async function withOwnerLinkToken<T>(rootPotId: string, fn: (linkToken: string) => Promise<T>): Promise<T> {
  const db = await getDb();
  const raw = generateToken();
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO share_links (id, pot_id, token_hash, label, role, allowed_person_ids, revoked)
       VALUES (?, ?, ?, '__mcp_internal__', 'owner', '[]', 0)`,
    )
    .bind(id, rootPotId, hashToken(raw))
    .run();
  try {
    return await fn(raw);
  } finally {
    await db.prepare(`UPDATE share_links SET revoked = 1 WHERE id = ?`).bind(id).run();
  }
}

export async function listChangeRequestsForJar(
  linkToken: string,
  status?: "pending" | "confirmed" | "rejected" | "expired",
): Promise<ChangeRequestRow[]> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can view change requests");

  const db = await getDb();
  const res = status
    ? await db
        .prepare(
          `SELECT * FROM change_requests
           WHERE root_pot_id = ? AND status = ?
           ORDER BY created_at DESC LIMIT 100`,
        )
        .bind(resolved.pot.id, status)
        .all<RawRow>()
    : await db
        .prepare(
          `SELECT * FROM change_requests
           WHERE root_pot_id = ?
           ORDER BY created_at DESC LIMIT 100`,
        )
        .bind(resolved.pot.id)
        .all<RawRow>();
  return (res.results ?? []).map(mapChangeRequest);
}

async function applyChangeRequest(
  rootPotId: string,
  req: ChangeRequestRow,
  decidedBy: string,
): Promise<Record<string, unknown>> {
  const p = (req.payload ?? {}) as Record<string, unknown>;
  return withOwnerLinkToken(rootPotId, async (linkToken) => {
    switch (req.tool) {
      case "create_pot": {
        const created = await createSubJar(linkToken, {
          parentPotId: typeof p["parent_pot_id"] === "string" ? p["parent_pot_id"] : undefined,
          name: String(p["name"]),
          auditSource: "mcp",
        });
        if (typeof p["planned_cents"] === "number") {
          await upsertPotPlan(linkToken, {
            potId: created.id,
            plannedCents: p["planned_cents"],
            auditSource: "mcp",
          });
        }
        return { pot_id: created.id, name: created.name };
      }
      case "update_pot": {
        const potId = String(p["pot_id"]);
        if (typeof p["name"] === "string") {
          await renameSubJar(linkToken, potId, p["name"]);
        }
        if (
          typeof p["planned_cents"] === "number" ||
          typeof p["carry_rule"] === "string" ||
          typeof p["fill_priority"] === "number"
        ) {
          await upsertPotPlan(linkToken, {
            potId,
            plannedCents: typeof p["planned_cents"] === "number" ? p["planned_cents"] : 0,
            carryRule: p["carry_rule"] as "add_on_top" | "carry_none" | "refill_up_to" | undefined,
            fillPriority: typeof p["fill_priority"] === "number" ? p["fill_priority"] : undefined,
            auditSource: "mcp",
          });
        }
        return { pot_id: potId };
      }
      case "create_entry": {
        return await createEntry(linkToken, {
          potId: typeof p["pot_id"] === "string" ? p["pot_id"] : undefined,
          direction: p["direction"] as "in" | "out",
          amount: Number(p["amount_cents"]),
          entryDate: String(p["entry_date"]),
          personId: typeof p["person_id"] === "string" ? p["person_id"] : null,
          note: typeof p["note"] === "string" ? p["note"] : undefined,
          auditSource: "mcp",
        });
      }
      case "update_entry": {
        const updated = await updateEntry(linkToken, String(p["entry_id"]), {
          potId: typeof p["pot_id"] === "string" ? p["pot_id"] : undefined,
          amount: typeof p["amount_cents"] === "number" ? p["amount_cents"] : undefined,
          entryDate: typeof p["entry_date"] === "string" ? p["entry_date"] : undefined,
          note: typeof p["note"] === "string" ? p["note"] : undefined,
          auditSource: "mcp",
        });
        return { entry_id: updated.id };
      }
      case "move_between_jars": {
        return await allocateToSubJar(linkToken, {
          fromPotId: typeof p["from_pot_id"] === "string" ? p["from_pot_id"] : undefined,
          toPotId: String(p["to_pot_id"]),
          direction: (p["direction"] as "in" | "out" | undefined) ?? "in",
          amount: Number(p["amount_cents"]),
          entryDate: String(p["entry_date"]),
          note: typeof p["note"] === "string" ? p["note"] : undefined,
          auditSource: "mcp",
        });
      }
      case "create_repeat": {
        return await createEntry(linkToken, {
          potId: typeof p["pot_id"] === "string" ? p["pot_id"] : undefined,
          direction: p["direction"] as "in" | "out",
          amount: Number(p["amount_cents"]),
          entryDate: String(p["entry_date"]),
          personId: typeof p["person_id"] === "string" ? p["person_id"] : null,
          note: typeof p["note"] === "string" ? p["note"] : undefined,
          recurrence: {
            frequency: p["frequency"] as "weekly" | "fortnightly" | "monthly" | "quarterly" | "yearly",
            endDate: typeof p["end_date"] === "string" ? p["end_date"] : undefined,
          },
          auditSource: "mcp",
        });
      }
      case "update_repeat": {
        return await updateRecurring(linkToken, String(p["rule_id"]), {
          amount: typeof p["amount_cents"] === "number" ? p["amount_cents"] : undefined,
          nextDate: typeof p["next_date"] === "string" ? p["next_date"] : undefined,
          frequency: p["frequency"] as "weekly" | "fortnightly" | "monthly" | "quarterly" | "yearly" | undefined,
          paused: typeof p["paused"] === "boolean" ? p["paused"] : undefined,
          note: typeof p["note"] === "string" ? p["note"] : undefined,
          auditSource: "mcp",
        });
      }
      case "stop_repeat": {
        return await cancelRecurring(linkToken, String(p["rule_id"]), "mcp");
      }
      case "create_funding_period": {
        const created = await createFundingPeriod(linkToken, {
          periodDate: String(p["period_date"]),
          expectedCents: Number(p["expected_cents"]),
          actualCents: typeof p["actual_cents"] === "number" ? p["actual_cents"] : null,
          cadence: p["cadence"] as "weekly" | "fortnightly" | "twice_monthly" | "monthly" | "custom" | "irregular" | undefined,
          label: typeof p["label"] === "string" ? p["label"] : null,
          auditSource: "mcp",
        });
        return { period_id: created.id };
      }
      case "allocate_period": {
        return await allocateFundingPeriod(linkToken, {
          periodId: String(p["period_id"]),
          actualCents: typeof p["actual_cents"] === "number" ? p["actual_cents"] : undefined,
          lines: (p["lines"] as Array<{
            potId: string;
            plannedCents: number;
            allocatedCents: number;
            carriedInCents?: number;
            reason?: string | null;
          }>) ?? [],
          auditSource: "mcp",
        });
      }
      case "record_adjustment": {
        const kind = String(p["kind"]);
        if (kind === "cut") {
          return await recordCut(linkToken, {
            periodId: String(p["period_id"]),
            potId: String(p["pot_id"]),
            newAllocatedCents: Number(p["new_allocated_cents"]),
            reason: typeof p["reason"] === "string" ? p["reason"] : null,
            auditSource: "mcp",
          });
        }
        if (kind === "borrow") {
          return await recordBorrow(linkToken, {
            periodId: String(p["period_id"]),
            fromPotId: String(p["from_pot_id"]),
            toPotId: String(p["to_pot_id"]),
            amountCents: Number(p["amount_cents"]),
            restoreBy: typeof p["restore_by"] === "string" ? p["restore_by"] : null,
            reason: typeof p["reason"] === "string" ? p["reason"] : null,
            auditSource: "mcp",
          });
        }
        return await recordRestore(linkToken, {
          borrowAdjustmentId: String(p["borrow_adjustment_id"]),
          periodId: String(p["period_id"]),
          fromPotId: typeof p["from_pot_id"] === "string" ? p["from_pot_id"] : undefined,
          reason: typeof p["reason"] === "string" ? p["reason"] : null,
          auditSource: "mcp",
        });
      }
      case "upsert_due_item": {
        const item = await upsertDueItem(linkToken, {
          id: typeof p["id"] === "string" ? p["id"] : undefined,
          potId: String(p["pot_id"]),
          kind: p["kind"] as "statement" | "bill" | "invoice" | "other" | undefined,
          label: String(p["label"]),
          closeDate: typeof p["close_date"] === "string" ? p["close_date"] : null,
          dueDate: String(p["due_date"]),
          dueCents: Number(p["due_cents"]),
          paidCents: typeof p["paid_cents"] === "number" ? p["paid_cents"] : undefined,
          auditSource: "mcp",
        });
        return { due_item_id: item.id };
      }
      case "delete_entry": {
        return await deleteEntry(
          linkToken,
          String(p["entry_id"]),
          typeof p["pot_id"] === "string" ? p["pot_id"] : undefined,
          "mcp",
        );
      }
      case "delete_pot": {
        return await deleteSubJar(linkToken, String(p["pot_id"]), "mcp");
      }
      case "restore": {
        return await restoreDeleteGroup(linkToken, String(p["delete_group"]));
      }
      default:
        throw new Error(`Unsupported change request tool: ${req.tool} (${decidedBy})`);
    }
  });
}

export async function decideChangeRequest(
  rootPotId: string,
  changeRequestId: string,
  decision: "confirmed" | "rejected",
  decidedBy: string,
  source: "app" | "share_link" | "mcp",
): Promise<{ status: "confirmed" | "rejected"; result?: Json | undefined }> {
  const db = await getDb();
  const raw = await db
    .prepare(`SELECT * FROM change_requests WHERE id = ? AND root_pot_id = ? LIMIT 1`)
    .bind(changeRequestId, rootPotId)
    .first<RawRow>();
  if (!raw) throw new Error("Change request not found");
  const req = mapChangeRequest(raw);
  if (req.status !== "pending") {
    throw new Error(`Change request is already ${req.status}`);
  }

  const nowIso = new Date().toISOString();
  if (decision === "rejected") {
    const claimed = await db
      .prepare(
        `UPDATE change_requests
         SET status = 'rejected', decided_at = ?, decided_by = ?
         WHERE id = ? AND status = 'pending'
         RETURNING id`,
      )
      .bind(nowIso, decidedBy, req.id)
      .first<{ id: string }>();
    if (!claimed) throw new Error("Change request was already decided");

    await buildAuditStatement(db, {
      rootPotId,
      actor: decidedBy,
      source,
      action: "reject",
      entity: "change_request",
      entityId: req.id,
      before: { status: "pending", tool: req.tool },
      after: { status: "rejected" },
    }).run();
    return { status: "rejected" };
  }

  // Claim atomically before applying so concurrent confirms cannot apply twice.
  const claimed = await db
    .prepare(
      `UPDATE change_requests
       SET status = 'confirmed', decided_at = ?, decided_by = ?
       WHERE id = ? AND status = 'pending'
       RETURNING id`,
    )
    .bind(nowIso, decidedBy, req.id)
    .first<{ id: string }>();
  if (!claimed) throw new Error("Change request was already decided");

  try {
    const result = await applyChangeRequest(rootPotId, req, decidedBy);
    await buildAuditStatement(db, {
      rootPotId,
      actor: decidedBy,
      source,
      action: "confirm",
      entity: "change_request",
      entityId: req.id,
      before: { status: "pending", tool: req.tool },
      after: { status: "confirmed", result: result as Json },
    }).run();
    return { status: "confirmed", result: result as Json };
  } catch (err) {
    // Roll status back to pending if applying failed
    await db
      .prepare(
        `UPDATE change_requests
         SET status = 'pending', decided_at = NULL, decided_by = NULL
         WHERE id = ?`,
      )
      .bind(req.id)
      .run();
    throw err;
  }
}

export async function decideChangeRequestByLink(
  linkToken: string,
  changeRequestId: string,
  decision: "confirmed" | "rejected",
) {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can decide change requests");
  const audit = await resolveAuditActor(resolved.link.id);
  return decideChangeRequest(
    resolved.pot.id,
    changeRequestId,
    decision,
    audit.actor,
    audit.source === "app" ? "app" : "share_link",
  );
}

async function executeMcpTool(
  auth: AuthenticatedApiToken,
  toolName: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const spec = MCP_TOOL_SPECS.find((t) => t.name === toolName);
  if (!spec) throw new Error(`Unknown tool: ${toolName}`);
  if (!auth.scopes.includes(spec.scope)) {
    throw new Error(`Missing required scope: ${spec.scope}`);
  }

  const db = await getDb();
  const settings = await getJarSettings(auth.rootPotId);
  const today = todayISO(settings.timezone);

  // Enforce idempotency on all mutating tools
  let idempotencyKey: string | null = null;
  let requestHash: string | null = null;
  if (spec.mutating) {
    idempotencyKey =
      typeof args["idempotency_key"] === "string" && args["idempotency_key"].trim()
        ? args["idempotency_key"].trim()
        : null;
    if (!idempotencyKey) {
      throw new Error("Mutating tools require an idempotency_key");
    }
    requestHash = hashIdempotencyPayload(toolName, args);
    const existing = await db
      .prepare(
        `SELECT request_hash, response FROM idempotency_keys
         WHERE key = ? AND token_id = ? LIMIT 1`,
      )
      .bind(idempotencyKey, auth.tokenId)
      .first<{ request_hash: string; response: string }>();

    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new Error("idempotency_key was already used with a different payload");
      }
      return JSON.parse(existing.response) as Record<string, unknown>;
    }
  }

  const saveIdempotent = async (result: Record<string, unknown>) => {
    if (idempotencyKey && requestHash) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO idempotency_keys (key, token_id, request_hash, response)
           VALUES (?, ?, ?, ?)`,
        )
        .bind(idempotencyKey, auth.tokenId, requestHash, JSON.stringify(result))
        .run();
    }
    await buildAuditStatement(db, {
      rootPotId: auth.rootPotId,
      actor: `token:${auth.tokenId}`,
      source: "mcp",
      action: spec.mutating ? "propose" : "read",
      entity: "mcp_tool",
      entityId: toolName,
      after: { token_name: auth.tokenName, tool: toolName },
    }).run();
    return result;
  };

  // --- READ TOOLS ---
  if (toolName === "list_pots" || toolName === "get_pot" || toolName === "reconcile") {
    const tree = await loadSubtree(auth.rootPotId);
    const treeIds = tree.map((p) => p.id);
    const entriesRes = await db
      .prepare(
        `SELECT e.* FROM entries e
         LEFT JOIN entry_states es ON es.entry_id = e.id
         WHERE e.pot_id IN (${placeholders(treeIds.length)})
           AND e.deleted_at IS NULL
           AND COALESCE(es.state, 'posted') NOT IN ('void', 'matched')`,
      )
      .bind(...treeIds)
      .all<RawRow>();
    const entries = (entriesRes.results ?? []).map(mapEntry);
    const stats = computePotNodeStats(tree, entries, today);

    if (toolName === "reconcile") {
      const external = (args["balances"] as Array<{ pot_id: string; external_cents: number }>) ?? [];
      const rows = external.map((item) => {
        const ledger = stats.get(item.pot_id)?.balance ?? 0;
        return {
          pot_id: item.pot_id,
          ledger_cents: ledger,
          external_cents: item.external_cents,
          diff_cents: item.external_cents - ledger,
        };
      });
      return saveIdempotent({ as_of: today, timezone: settings.timezone, rows });
    }

    if (toolName === "get_pot") {
      const potId = typeof args["pot_id"] === "string" ? args["pot_id"] : auth.rootPotId;
      const pot = tree.find((p) => p.id === potId);
      if (!pot) throw new Error("Pot not found in this jar");
      const subIds = collectSubtreeIds(tree, pot.id);
      const totals = computeJarTotals(pot.id, subIds, entries, today);
      let planRow = null;
      if (settings.planning_enabled) {
        const plan = await withOwnerLinkToken(auth.rootPotId, (t) => getPlanningData(t));
        planRow = plan.rows.find((r) => r.potId === pot.id) ?? null;
      }
      return saveIdempotent({ pot, as_of: today, ...totals, plan: planRow });
    }

    return saveIdempotent({
      as_of: today,
      timezone: settings.timezone,
      planning_enabled: settings.planning_enabled,
      pots: tree.map((p) => ({
        id: p.id,
        name: p.name,
        parent_pot_id: p.parent_pot_id,
        currency: p.currency,
        balance_cents: stats.get(p.id)?.balance ?? 0,
        rollup_cents: stats.get(p.id)?.rollup ?? 0,
      })),
    });
  }

  if (toolName === "list_entries") {
    const tree = await loadSubtree(auth.rootPotId);
    const treeIds = tree.map((p) => p.id);
    const where: string[] = [`e.pot_id IN (${placeholders(treeIds.length)})`];
    const params: unknown[] = [...treeIds];
    if (!args["include_deleted"]) where.push(`e.deleted_at IS NULL`);
    if (typeof args["pot_id"] === "string") {
      where.push(`e.pot_id = ?`);
      params.push(args["pot_id"]);
    }
    if (typeof args["date_from"] === "string") {
      where.push(`e.entry_date >= ?`);
      params.push(args["date_from"]);
    }
    if (typeof args["date_to"] === "string") {
      where.push(`e.entry_date <= ?`);
      params.push(args["date_to"]);
    }
    if (args["direction"] === "in" || args["direction"] === "out") {
      where.push(`e.direction = ?`);
      params.push(args["direction"]);
    }
    if (typeof args["state"] === "string") {
      where.push(`COALESCE(es.state, 'posted') = ?`);
      params.push(args["state"]);
    }
    const limit = Math.min(200, Math.max(1, Number(args["limit"] ?? 50)));
    const res = await db
      .prepare(
        `SELECT e.*, COALESCE(es.state, 'posted') AS entry_state
         FROM entries e
         LEFT JOIN entry_states es ON es.entry_id = e.id
         WHERE ${where.join(" AND ")}
         ORDER BY e.entry_date DESC, e.created_at DESC
         LIMIT ?`,
      )
      .bind(...params, limit)
      .all<RawRow>();
    return saveIdempotent({
      entries: (res.results ?? []).map((r) => ({
        ...mapEntry(r),
        state: String(r["entry_state"]),
      })),
    });
  }

  if (toolName === "list_upcoming") {
    const tree = await loadSubtree(auth.rootPotId);
    const treeIds = tree.map((p) => p.id);
    const ph = placeholders(treeIds.length);
    const [entriesRes, recRes] = await Promise.all([
      db
        .prepare(`SELECT * FROM entries WHERE pot_id IN (${ph}) AND deleted_at IS NULL`)
        .bind(...treeIds)
        .all<RawRow>(),
      db
        .prepare(`SELECT * FROM recurring_entries WHERE pot_id IN (${ph}) AND deleted_at IS NULL`)
        .bind(...treeIds)
        .all<RawRow>(),
    ]);
    const upcoming = buildUpcoming({
      entries: (entriesRes.results ?? []).map(mapEntry),
      rules: (recRes.results ?? []).map((r) => toRecurringRule(mapRecurring(r))),
      scopeId: auth.rootPotId,
      subtreeIds: new Set(treeIds),
      nameById: new Map(tree.map((p) => [p.id, p.name])),
      today,
    });
    return saveIdempotent({ as_of: today, items: upcoming });
  }

  if (
    toolName === "list_funding_periods" ||
    toolName === "list_due_items" ||
    toolName === "get_spending_room"
  ) {
    if (!settings.planning_enabled) {
      return saveIdempotent({
        planning_enabled: false,
        message: "Planning is off for this jar.",
      });
    }
    const periodId = typeof args["period_id"] === "string" ? args["period_id"] : undefined;
    const plan = await withOwnerLinkToken(auth.rootPotId, (t) => getPlanningData(t, periodId));
    if (toolName === "list_funding_periods") {
      return saveIdempotent({
        planning_enabled: true,
        periods: plan.periods,
        active_period: plan.activePeriod,
        rows: plan.rows,
        summary: plan.summary,
      });
    }
    if (toolName === "list_due_items") {
      return saveIdempotent({ planning_enabled: true, due_items: plan.dueItems });
    }
    const filterPot = typeof args["pot_id"] === "string" ? args["pot_id"] : null;
    const rooms = plan.dueItems
      .filter((d) => !filterPot || d.pot_id === filterPot)
      .map((d) => ({
        due_item_id: d.id,
        pot_id: d.pot_id,
        pot_name: d.potName,
        label: d.label,
        due_date: d.due_date,
        ...d.spendingRoom,
      }));
    return saveIdempotent({ planning_enabled: true, spending_room: rooms });
  }

  if (toolName === "list_staged_rows") {
    const tree = await loadSubtree(auth.rootPotId);
    const treeIds = tree.map((p) => p.id);
    const brainsRes = await db
      .prepare(`SELECT id FROM jar_brains WHERE pot_id IN (${placeholders(treeIds.length)})`)
      .bind(...treeIds)
      .all<{ id: string }>();
    const brainIds = (brainsRes.results ?? []).map((b) => b.id);
    if (brainIds.length === 0) return saveIdempotent({ rows: [] });
    const rowsRes = await db
      .prepare(
        `SELECT * FROM brain_facts
         WHERE brain_id IN (${placeholders(brainIds.length)}) AND status = 'pending'
         ORDER BY entry_date DESC LIMIT 100`,
      )
      .bind(...brainIds)
      .all<RawRow>();
    return saveIdempotent({ rows: (rowsRes.results ?? []).map(mapBrainFact) });
  }

  if (toolName === "list_change_requests") {
    const status = typeof args["status"] === "string" ? args["status"] : null;
    const res = status
      ? await db
          .prepare(
            `SELECT * FROM change_requests
             WHERE root_pot_id = ? AND status = ?
             ORDER BY created_at DESC LIMIT 100`,
          )
          .bind(auth.rootPotId, status)
          .all<RawRow>()
      : await db
          .prepare(
            `SELECT * FROM change_requests
             WHERE root_pot_id = ?
             ORDER BY created_at DESC LIMIT 100`,
          )
          .bind(auth.rootPotId)
          .all<RawRow>();
    return saveIdempotent({ change_requests: (res.results ?? []).map(mapChangeRequest) });
  }

  if (toolName === "get_audit_log") {
    const limit = Math.min(200, Math.max(1, Number(args["limit"] ?? 50)));
    const res = await db
      .prepare(`SELECT * FROM audit_log WHERE root_pot_id = ? ORDER BY at DESC LIMIT ?`)
      .bind(auth.rootPotId, limit)
      .all<RawRow>();
    return saveIdempotent({ entries: (res.results ?? []).map(mapAuditLog) });
  }

  // --- IMPORT TOOL (pots:import) ---
  if (toolName === "stage_import") {
    const result = await stageIntegrationImport(auth, {
      batchLabel: typeof args["batch_label"] === "string" ? args["batch_label"] : undefined,
      rows: (args["rows"] as Parameters<typeof stageIntegrationImport>[1]["rows"]) ?? [],
      source: "mcp",
    });
    return saveIdempotent({ staged_for_review: true, ...result });
  }

  // --- CONFIRM / REJECT TOOLS (pots:confirm) ---
  if (toolName === "confirm_change" || toolName === "reject_change") {
    const changeRequestId = String(args["change_request_id"] ?? "");
    if (!changeRequestId) throw new Error("change_request_id is required");
    const outcome = await decideChangeRequest(
      auth.rootPotId,
      changeRequestId,
      toolName === "confirm_change" ? "confirmed" : "rejected",
      `token:${auth.tokenId}`,
      "mcp",
    );
    return saveIdempotent(outcome);
  }

  // --- DELETE / WRITE TOOLS (stage change_request for review; NEVER mutate ledger directly) ---
  if (toolName === "delete_entry" || toolName === "delete_pot") {
    if (args["confirm"] !== true) {
      throw new Error(
        "Destructive delete tools require confirm: true to stage a change request for review",
      );
    }
  }

  const changeRequestId = crypto.randomUUID();
  const { idempotency_key: _ik, ...payloadWithoutKey } = args;

  await db
    .prepare(
      `INSERT INTO change_requests (
         id, root_pot_id, actor, source, tool, kind, payload, status, idempotency_key
       )
       VALUES (?, ?, ?, 'mcp', ?, ?, ?, 'pending', ?)`,
    )
    .bind(
      changeRequestId,
      auth.rootPotId,
      `token:${auth.tokenId}`,
      toolName,
      spec.scope === "pots:delete" ? "delete" : "write",
      JSON.stringify(payloadWithoutKey),
      idempotencyKey,
    )
    .run();

  return saveIdempotent({
    change_request_id: changeRequestId,
    status: "pending",
    requires_confirmation: true,
    message:
      "Staged in the review queue. A person must confirm this change in the app (or via confirm_change if pots:confirm was granted).",
  });
}

export async function handleMcpJsonRpc(
  auth: AuthenticatedApiToken,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const id = (body["id"] ?? null) as string | number | null;
  const method = String(body["method"] ?? "");
  const params = (body["params"] ?? {}) as Record<string, unknown>;

  try {
    await assertMcpRateLimit(auth.tokenId);

    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "money-jar-mcp", version: "1.0.0" },
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (method === "tools/list") {
      const allowed = MCP_TOOL_SPECS.filter((t) => auth.scopes.includes(t.scope)).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      return { jsonrpc: "2.0", id, result: { tools: allowed } };
    }

    if (method === "tools/call") {
      const name = String(params["name"] ?? "");
      const args = (params["arguments"] ?? {}) as Record<string, unknown>;
      const data = await executeMcpTool(auth, name, args);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
        },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : "MCP tool call failed",
      },
    };
  }
}
