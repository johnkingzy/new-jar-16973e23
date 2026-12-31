import { getDb } from "./cf-env.server";
import { mapApiToken, type RawRow } from "@/db/mappers";
import type { ApiTokenScope } from "@/db/types";
import { buildAuditStatement, resolveAuditActor } from "./audit.server";
import { generateToken, hashToken, resolveLink } from "./pot-scope.server";
import { requireUserId } from "./session.server";

export const ALL_API_TOKEN_SCOPES: readonly ApiTokenScope[] = [
  "pots:read",
  "pots:write",
  "pots:import",
  "pots:delete",
  "pots:confirm",
];

export interface ApiTokenSummary {
  id: string;
  name: string;
  scopes: ApiTokenScope[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface AuthenticatedApiToken {
  tokenId: string;
  tokenName: string;
  rootPotId: string;
  ownerUserId: string;
  scopes: ApiTokenScope[];
}

export async function createApiToken(
  linkToken: string,
  input: {
    name: string;
    scopes: ApiTokenScope[];
    expiresAt?: string | null | undefined;
  },
): Promise<{ id: string; rawToken: string; scopes: ApiTokenScope[] }> {
  const userId = await requireUserId();
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can create API tokens");
  if (!resolved.ownerUserId || resolved.ownerUserId !== userId) {
    throw new Error("Save this jar to your account as owner before creating API tokens");
  }
  if (input.scopes.length === 0) throw new Error("Pick at least one scope");

  const uniqueScopes = [...new Set(input.scopes)];
  const rawToken = `mjt_${generateToken()}`;
  const tokenHash = hashToken(rawToken);
  const id = crypto.randomUUID();
  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);

  await db.batch([
    db
      .prepare(
        `INSERT INTO api_tokens (id, owner_user_id, root_pot_id, name, token_hash, scopes, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        userId,
        resolved.pot.id,
        input.name.trim(),
        tokenHash,
        JSON.stringify(uniqueScopes),
        input.expiresAt ?? null,
      ),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "create",
      entity: "api_token",
      entityId: id,
      after: { name: input.name.trim(), scopes: uniqueScopes, expires_at: input.expiresAt ?? null },
    }),
  ]);

  return { id, rawToken, scopes: uniqueScopes };
}

export async function listApiTokens(linkToken: string): Promise<ApiTokenSummary[]> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can view API tokens");

  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT id, owner_user_id, root_pot_id, name, '' AS token_hash, scopes, expires_at, revoked_at, last_used_at, created_at
       FROM api_tokens
       WHERE root_pot_id = ?
       ORDER BY created_at DESC`,
    )
    .bind(resolved.pot.id)
    .all<RawRow>();

  return (res.results ?? []).map((r) => {
    const mapped = mapApiToken(r);
    return {
      id: mapped.id,
      name: mapped.name,
      scopes: mapped.scopes,
      expiresAt: mapped.expires_at,
      revokedAt: mapped.revoked_at,
      lastUsedAt: mapped.last_used_at,
      createdAt: mapped.created_at,
    };
  });
}

export async function revokeApiToken(linkToken: string, tokenId: string): Promise<{ ok: true }> {
  const resolved = await resolveLink(linkToken);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can revoke API tokens");

  const db = await getDb();
  const audit = await resolveAuditActor(resolved.link.id);
  const nowIso = new Date().toISOString();

  const existing = await db
    .prepare(
      `SELECT id FROM api_tokens
       WHERE id = ? AND root_pot_id = ? AND revoked_at IS NULL
       LIMIT 1`,
    )
    .bind(tokenId, resolved.pot.id)
    .first<{ id: string }>();

  if (!existing) throw new Error("API token not found or already revoked");

  await db.batch([
    db
      .prepare(
        `UPDATE api_tokens SET revoked_at = ?
         WHERE id = ? AND root_pot_id = ? AND revoked_at IS NULL`,
      )
      .bind(nowIso, tokenId, resolved.pot.id),
    buildAuditStatement(db, {
      rootPotId: resolved.pot.id,
      actor: audit.actor,
      source: audit.source,
      action: "revoke",
      entity: "api_token",
      entityId: tokenId,
      after: { revoked_at: nowIso },
    }),
  ]);
  return { ok: true };
}

export class ApiAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export async function authenticateApiToken(
  request: Request,
  requiredScope?: ApiTokenScope,
): Promise<AuthenticatedApiToken> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const raw = match?.[1]?.trim();
  if (!raw) throw new ApiAuthError("Missing Bearer token", 401);

  const db = await getDb();
  const row = await db
    .prepare(
      `SELECT t.*
       FROM api_tokens t
       JOIN pots p ON p.id = t.root_pot_id
       WHERE t.token_hash = ? AND t.revoked_at IS NULL AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(hashToken(raw))
    .first<RawRow>();

  if (!row) throw new ApiAuthError("Invalid or revoked API token", 401);
  const token = mapApiToken(row);

  if (token.expires_at) {
    const expMs = Date.parse(token.expires_at);
    if (Number.isNaN(expMs) || expMs <= Date.now()) {
      throw new ApiAuthError("API token has expired", 401);
    }
  }
  if (requiredScope && !token.scopes.includes(requiredScope)) {
    throw new ApiAuthError(`Missing required scope: ${requiredScope}`, 403);
  }

  // Best-effort last_used_at update
  await db
    .prepare(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), token.id)
    .run();

  return {
    tokenId: token.id,
    tokenName: token.name,
    rootPotId: token.root_pot_id,
    ownerUserId: token.owner_user_id,
    scopes: token.scopes,
  };
}
