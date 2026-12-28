import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { getDb } from "./cf-env.server";
import { mapAuditLog, type RawRow } from "@/db/mappers";
import type { AuditSource } from "@/db/types";
import type { AuditLogEntry } from "./pot-types";
import { resolveLink } from "./pot-scope.server";
import { getOptionalUserId } from "./session.server";

export type AuditRecordInput = {
  rootPotId: string;
  actor: string;
  source: AuditSource;
  action: string;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  requestId?: string | null;
};

export type AuditActorInfo = {
  actor: string;
  source: AuditSource;
};

export async function resolveAuditActor(
  linkId: string,
  sourceOverride?: AuditSource,
): Promise<AuditActorInfo> {
  const userId = await getOptionalUserId();
  if (userId) {
    return {
      actor: `user:${userId}`,
      source: sourceOverride ?? "app",
    };
  }
  return {
    actor: `link:${linkId}`,
    source: sourceOverride ?? "share_link",
  };
}

function serializeAuditJson(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

/**
 * Returns a D1PreparedStatement for inserting an audit row, so mutations can
 * commit the ledger change and audit entry atomically in the same db.batch().
 */
export function buildAuditStatement(
  db: D1Database,
  input: AuditRecordInput,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (id, root_pot_id, actor, source, action, entity, entity_id, before, after, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      input.rootPotId,
      input.actor,
      input.source,
      input.action,
      input.entity,
      input.entityId,
      serializeAuditJson(input.before),
      serializeAuditJson(input.after),
      input.requestId ?? null,
    );
}

export async function recordAudit(input: AuditRecordInput): Promise<void> {
  const db = await getDb();
  await buildAuditStatement(db, input).run();
}

export async function listAuditLog(
  token: string,
  options?: { limit?: number | undefined; entity?: string | undefined },
): Promise<AuditLogEntry[]> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can view the audit log");

  const db = await getDb();
  const limit = Math.min(200, Math.max(1, options?.limit ?? 50));

  const res = options?.entity
    ? await db
        .prepare(
          `SELECT * FROM audit_log
           WHERE root_pot_id = ? AND entity = ?
           ORDER BY at DESC
           LIMIT ?`,
        )
        .bind(resolved.pot.id, options.entity, limit)
        .all<RawRow>()
    : await db
        .prepare(
          `SELECT * FROM audit_log
           WHERE root_pot_id = ?
           ORDER BY at DESC
           LIMIT ?`,
        )
        .bind(resolved.pot.id, limit)
        .all<RawRow>();

  return (res.results ?? []).map((row) => {
    const mapped = mapAuditLog(row);
    return {
      id: mapped.id,
      rootPotId: mapped.root_pot_id,
      actor: mapped.actor,
      source: mapped.source,
      action: mapped.action,
      entity: mapped.entity,
      entityId: mapped.entity_id,
      before: mapped.before,
      after: mapped.after,
      at: mapped.at,
    };
  });
}
