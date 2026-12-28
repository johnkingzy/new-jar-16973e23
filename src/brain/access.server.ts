import { getDb } from "@/lib/cf-env.server";
import { placeholders } from "@/db/mappers";
import { getJarSettings } from "@/lib/jar-settings.server";
import { collectSubtreeIds } from "@/lib/jar-totals";
import {
  resolveScope,
  type JarSettings,
  type PotConfig,
  type PotRow,
  type ResolvedLink,
} from "@/lib/pots.server";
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
  linkTreeIds: string[];
  subtreeIds: Set<string>;
  subtreeBrainIds: string[];
  settings?: JarSettings | undefined;
};

async function loadSubtreeBrainIds(potIds: string[], ownBrainId: string): Promise<string[]> {
  if (potIds.length === 0) return [ownBrainId];
  const db = await getDb();
  const res = await db
    .prepare(`SELECT id FROM jar_brains WHERE pot_id IN (${placeholders(potIds.length)})`)
    .bind(...potIds)
    .all<{ id: string }>();
  const ids = (res.results ?? []).map((row) => row.id);
  if (!ids.includes(ownBrainId)) ids.unshift(ownBrainId);
  return ids;
}

async function getOrCreateBrain(potId: string): Promise<JarBrainRow> {
  const db = await getDb();
  const existing = await db
    .prepare(`SELECT id, pot_id, xai_collection_id, disabled_at FROM jar_brains WHERE pot_id = ? LIMIT 1`)
    .bind(potId)
    .first<JarBrainRow>();
  if (existing) return existing;

  const id = crypto.randomUUID();
  await db
    .prepare(`INSERT INTO jar_brains (id, pot_id) VALUES (?, ?) ON CONFLICT(pot_id) DO NOTHING`)
    .bind(id, potId)
    .run();

  const row = await db
    .prepare(`SELECT id, pot_id, xai_collection_id, disabled_at FROM jar_brains WHERE pot_id = ? LIMIT 1`)
    .bind(potId)
    .first<JarBrainRow>();
  if (!row) throw new Error("Couldn't open the jar brain.");
  return row;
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
  const [subtreeBrainIds, settings] = await Promise.all([
    loadSubtreeBrainIds([...subtreeIds], brain.id),
    getJarSettings(resolved.pot.id),
  ]);
  return {
    userId,
    token,
    resolved,
    scope,
    tree,
    brain,
    linkTreeIds: tree.map((p) => p.id),
    subtreeIds,
    subtreeBrainIds,
    settings,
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

    const db = await getDb();
    const row = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM brain_facts WHERE brain_id = ? AND status = 'pending'`)
      .bind(brain.id)
      .first<{ cnt: number }>();

    return {
      enabled: true,
      brainId: brain.id,
      potId: scope.id,
      pendingFacts: row?.cnt ?? 0,
      copy: SHARED_BRAIN_COPY,
    };
  } catch {
    return { enabled: false };
  }
}
