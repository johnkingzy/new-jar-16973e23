import crypto from "crypto";
import { getDb } from "./cf-env.server";
import { mapPot, parseStringArray, placeholders, toBool, type RawRow } from "@/db/mappers";
import {
  toPotConfig,
  type PotConfig,
  type PotRow,
  type ResolvedLink,
  type ShareLink,
} from "./pot-types";
import type { ShareRole } from "./roles";

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export async function resolveLink(token: string): Promise<ResolvedLink | null> {
  const db = await getDb();
  const tokenHash = hashToken(token);

  const row = await db
    .prepare(
      `SELECT
         sl.id AS sl_id,
         sl.pot_id AS sl_pot_id,
         sl.token_hash AS sl_token_hash,
         sl.label AS sl_label,
         sl.role AS sl_role,
         sl.allowed_person_ids AS sl_allowed_person_ids,
         sl.revoked AS sl_revoked,
         p.id AS p_id,
         p.name AS p_name,
         p.currency AS p_currency,
         p.currency_symbol AS p_currency_symbol,
         p.owner_user_id AS p_owner_user_id,
         p.parent_pot_id AS p_parent_pot_id,
         p.created_at AS p_created_at
       FROM share_links sl
       JOIN pots p ON p.id = sl.pot_id
       WHERE sl.token_hash = ? AND sl.revoked = 0 AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(tokenHash)
    .first<RawRow>();

  if (!row) return null;

  const link: ShareLink = {
    id: String(row["sl_id"]),
    pot_id: String(row["sl_pot_id"]),
    token_hash: String(row["sl_token_hash"]),
    label: (row["sl_label"] as string | null) ?? null,
    role: row["sl_role"] as ShareRole,
    allowed_person_ids: parseStringArray(row["sl_allowed_person_ids"]),
    revoked: toBool(row["sl_revoked"]),
  };

  const potRow: PotRow = {
    id: String(row["p_id"]),
    name: String(row["p_name"]),
    currency: String(row["p_currency"]),
    currency_symbol: String(row["p_currency_symbol"]),
    owner_user_id: (row["p_owner_user_id"] as string | null) ?? null,
    parent_pot_id: (row["p_parent_pot_id"] as string | null) ?? null,
    created_at: String(row["p_created_at"]),
  };

  return { pot: toPotConfig(potRow), link, ownerUserId: potRow.owner_user_id };
}

/** Every active jar in the tree rooted at `rootId`, including the root itself. */
export async function loadSubtree(rootId: string): Promise<PotRow[]> {
  const db = await getDb();
  const rootRaw = await db
    .prepare(`SELECT * FROM pots WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .bind(rootId)
    .first<RawRow>();
  if (!rootRaw) return [];

  const all: PotRow[] = [mapPot(rootRaw)];
  let frontier = [rootId];
  for (let depth = 0; depth < 12 && frontier.length > 0; depth += 1) {
    const res = await db
      .prepare(
        `SELECT * FROM pots
         WHERE parent_pot_id IN (${placeholders(frontier.length)}) AND deleted_at IS NULL`,
      )
      .bind(...frontier)
      .all<RawRow>();
    const children = (res.results ?? []).map(mapPot);
    const fresh = children.filter((c) => !all.some((p) => p.id === c.id));
    if (fresh.length === 0) break;
    all.push(...fresh);
    frontier = fresh.map((c) => c.id);
  }
  return all;
}

/**
 * A share link grants access to the whole tree beneath the jar it points at, so
 * every read and write resolves the link first and then checks that the jar it
 * is asked to act on really is inside that tree.
 */
export async function resolveScope(
  token: string,
  potId?: string | undefined,
): Promise<{ resolved: ResolvedLink; scope: PotConfig; tree: PotRow[] }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");

  const tree = await loadSubtree(resolved.pot.id);
  if (!potId || potId === resolved.pot.id) {
    return { resolved, scope: resolved.pot, tree };
  }

  const match = tree.find((p) => p.id === potId);
  if (!match) throw new Error("That jar isn't part of this link");
  return { resolved, scope: toPotConfig(match), tree };
}
