/**
 * Who may talk to a jar's brain, and which ids that talk is allowed to see.
 *
 * Flag off by default. Unclaimed jars and anonymous visitors never get a row.
 * Kill one jar: UPDATE jar_brains SET disabled_at = now(). That only works
 * after a row exists. Kill everything: JAR_BRAIN_ENABLED=false.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { collectSubtreeIds } from "@/lib/jar-totals";
import { resolveScope, type PotConfig, type PotRow, type ResolvedLink } from "@/lib/pots.server";
import { getOptionalUserIdFromRequest } from "@/lib/session.server";
import { brainEnabledFor } from "./rollout";
import { SHARED_BRAIN_COPY, type BrainStatus } from "./types";

export { brainEnabledFor, potRolloutBucket } from "./rollout";

export class BrainDisabledError extends Error {
  constructor(message = "Brain is not available on this jar.") {
    super(message);
    this.name = "BrainDisabledError";
  }
}

export type JarBrainRow = {
  id: string;
  pot_id: string;
  xai_collection_id: string | null;
  disabled_at: string | null;
};

export type BrainContext = {
  userId: string;
  token: string;
  resolved: ResolvedLink;
  scope: PotConfig;
  tree: PotRow[];
  brain: JarBrainRow;
  /** Share-link root tree. People load. */
  linkTreeIds: string[];
  /** Open jar plus descendants. Facts, ledger queries, confirm targets. */
  subtreeIds: Set<string>;
  /** Brain rows for that same subtree. Always includes this jar's brain. */
  subtreeBrainIds: string[];
};

async function loadSubtreeBrainIds(potIds: string[], ownBrainId: string): Promise<string[]> {
  if (potIds.length === 0) return [ownBrainId];
  const { data, error } = await supabaseAdmin.from("jar_brains").select("id").in("pot_id", potIds);
  if (error) throw new Error("Couldn't load brains.");
  const ids = (data ?? []).map((row) => row.id);
  if (!ids.includes(ownBrainId)) ids.unshift(ownBrainId);
  return ids;
}

async function getOrCreateBrain(potId: string): Promise<JarBrainRow> {
  const { data: existing, error: readError } = await supabaseAdmin
    .from("jar_brains")
    .select("id, pot_id, xai_collection_id, disabled_at")
    .eq("pot_id", potId)
    .maybeSingle();

  if (readError) throw new Error("Couldn't open the jar brain.");
  if (existing) return existing;

  const { data: created, error: insertError } = await supabaseAdmin
    .from("jar_brains")
    .insert({ pot_id: potId })
    .select("id, pot_id, xai_collection_id, disabled_at")
    .single();

  if (insertError) {
    // Two first-opens racing: the unique pot_id constraint wins, then we read.
    const { data: raced, error: racedError } = await supabaseAdmin
      .from("jar_brains")
      .select("id, pot_id, xai_collection_id, disabled_at")
      .eq("pot_id", potId)
      .maybeSingle();
    if (racedError || !raced) throw new Error("Couldn't open the jar brain.");
    return raced;
  }

  if (!created) throw new Error("Couldn't open the jar brain.");
  return created;
}

export async function requireBrainContext(
  token: string,
  potId?: string | undefined,
  request?: Request | undefined,
): Promise<BrainContext> {
  const userId = await getOptionalUserIdFromRequest(request);
  if (!userId) throw new Error("Sign in with your email first.");

  const { resolved, scope, tree } = await resolveScope(token, potId);
  if (!resolved.ownerUserId) {
    throw new Error("Save this jar to an account first.");
  }
  if (!brainEnabledFor(scope.id)) throw new BrainDisabledError();

  const brain = await getOrCreateBrain(scope.id);
  if (brain.disabled_at) throw new BrainDisabledError();

  const subtreeIds = collectSubtreeIds(tree, scope.id);
  return {
    userId,
    token,
    resolved,
    scope,
    tree,
    brain,
    linkTreeIds: tree.map((p) => p.id),
    subtreeIds,
    subtreeBrainIds: await loadSubtreeBrainIds([...subtreeIds], brain.id),
  };
}

export async function brainStatus(
  token: string,
  potId?: string | undefined,
  request?: Request | undefined,
): Promise<BrainStatus> {
  const userId = await getOptionalUserIdFromRequest(request);
  if (!userId) return { enabled: false };

  try {
    const { resolved, scope } = await resolveScope(token, potId);
    if (!resolved.ownerUserId) return { enabled: false };
    if (!brainEnabledFor(scope.id)) return { enabled: false };

    const brain = await getOrCreateBrain(scope.id);
    if (brain.disabled_at) return { enabled: false };

    const { count, error: countError } = await supabaseAdmin
      .from("brain_facts")
      .select("id", { count: "exact", head: true })
      .eq("brain_id", brain.id)
      .eq("status", "pending");

    if (countError) throw countError;

    return {
      enabled: true,
      brainId: brain.id,
      potId: scope.id,
      pendingFacts: count ?? 0,
      copy: SHARED_BRAIN_COPY,
    };
  } catch {
    return { enabled: false };
  }
}
