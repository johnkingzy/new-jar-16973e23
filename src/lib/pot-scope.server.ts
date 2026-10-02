import crypto from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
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
  const supabase = supabaseAdmin;
  const tokenHash = hashToken(token);

  const { data, error } = await supabase
    .from("share_links")
    .select("*, pots(*)")
    .eq("token_hash", tokenHash)
    .eq("revoked", false)
    .single();

  if (error || !data) return null;

  const link: ShareLink = {
    id: data.id,
    pot_id: data.pot_id,
    token_hash: data.token_hash,
    label: data.label,
    role: data.role as ShareRole,
    allowed_person_ids: data.allowed_person_ids ?? [],
    revoked: data.revoked,
  };

  const potRow = data.pots as unknown as PotRow;

  return { pot: toPotConfig(potRow), link, ownerUserId: potRow.owner_user_id };
}

/** Every jar in the tree rooted at `rootId`, including the root itself. */
export async function loadSubtree(rootId: string): Promise<PotRow[]> {
  const supabase = supabaseAdmin;
  const { data: root } = await supabase.from("pots").select("*").eq("id", rootId).maybeSingle();
  if (!root) return [];

  const all: PotRow[] = [root];
  let frontier = [rootId];
  // Depth-bounded so a cycle introduced by bad data can never spin forever.
  for (let depth = 0; depth < 12 && frontier.length > 0; depth += 1) {
    const { data: children } = await supabase
      .from("pots")
      .select("*")
      .in("parent_pot_id", frontier);
    const fresh = (children ?? []).filter((c) => !all.some((p) => p.id === c.id));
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
