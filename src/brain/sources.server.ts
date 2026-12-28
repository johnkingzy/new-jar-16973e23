import { getDb, getR2 } from "@/lib/cf-env.server";
import { placeholders, toBool, type RawRow } from "@/db/mappers";
import type { BrainContext } from "./access.server";
import {
  deleteCollection,
  deleteXaiFile,
  recreateBrainCollection,
  removeDocumentFromCollection,
} from "./collections.server";
import type { BrainIndexStatus, BrainSourceStatus, BrainSourceSummary } from "./types";

function asSourceStatus(value: string): BrainSourceStatus {
  if (value === "queued" || value === "extracting" || value === "ready" || value === "failed") {
    return value;
  }
  return "failed";
}

function asIndexStatus(value: string): BrainIndexStatus {
  if (value === "pending" || value === "ready" || value === "failed") return value;
  return "failed";
}

function canDeleteSources(ctx: BrainContext): boolean {
  const role = ctx.resolved.link.role;
  return role === "owner" || role === "editor";
}

export async function listBrainSources(ctx: BrainContext): Promise<BrainSourceSummary[]> {
  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT id, filename, mime, byte_size, status, index_status, fact_count, truncated, error, created_at
       FROM brain_sources
       WHERE brain_id = ?
       ORDER BY created_at DESC`,
    )
    .bind(ctx.brain.id)
    .all<RawRow>();

  return (res.results ?? []).map((row) => ({
    id: String(row["id"]),
    filename: String(row["filename"]),
    mime: String(row["mime"]),
    byteSize: Number(row["byte_size"]),
    status: asSourceStatus(String(row["status"])),
    indexStatus: asIndexStatus(String(row["index_status"])),
    factCount: Number(row["fact_count"]),
    truncated: toBool(row["truncated"]),
    error: (row["error"] as string | null) ?? null,
    createdAt: String(row["created_at"]),
  }));
}

async function removeStorageObject(path: string): Promise<void> {
  const r2 = await getR2();
  await r2.delete(path);
}

async function emptyStoragePrefix(brainId: string): Promise<void> {
  const r2 = await getR2();
  let cursor: string | undefined;
  do {
    const listed = await r2.list({
      prefix: `${brainId}/`,
      ...(cursor ? { cursor } : {}),
    });
    const keys = listed.objects.map((o) => o.key);
    if (keys.length > 0) {
      await r2.delete(keys);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}

async function detachXaiSource(collectionId: string | null, fileId: string | null): Promise<void> {
  if (collectionId && fileId) {
    try {
      await removeDocumentFromCollection(collectionId, fileId);
    } catch {
      // Keep sweeping storage even if xAI is down.
    }
  }
  if (fileId) {
    try {
      await deleteXaiFile(fileId);
    } catch {
      // Same: unpaid files are worse than a noisy log.
    }
  }
}

export async function deleteBrainSource(
  ctx: BrainContext,
  sourceId: string,
): Promise<{ ok: true }> {
  if (!canDeleteSources(ctx)) throw new Error("Not allowed to delete uploads.");
  const db = await getDb();

  const source = await db
    .prepare(
      `SELECT id, storage_path, xai_file_id
       FROM brain_sources
       WHERE id = ? AND brain_id = ?
       LIMIT 1`,
    )
    .bind(sourceId, ctx.brain.id)
    .first<{ id: string; storage_path: string; xai_file_id: string | null }>();

  if (!source) throw new Error("Upload not found.");

  await db
    .prepare(
      `DELETE FROM brain_facts WHERE source_id = ? AND brain_id = ? AND status = 'pending'`,
    )
    .bind(sourceId, ctx.brain.id)
    .run();

  await db
    .prepare(`UPDATE brain_facts SET source_id = NULL WHERE source_id = ? AND brain_id = ?`)
    .bind(sourceId, ctx.brain.id)
    .run();

  try {
    await removeStorageObject(source.storage_path);
  } catch {
    // Row still goes.
  }
  await detachXaiSource(ctx.brain.xai_collection_id, source.xai_file_id);

  await db
    .prepare(`DELETE FROM brain_sources WHERE id = ? AND brain_id = ?`)
    .bind(sourceId, ctx.brain.id)
    .run();

  return { ok: true };
}

export async function wipeBrain(ctx: BrainContext): Promise<{ ok: true }> {
  if (ctx.resolved.link.role !== "owner") {
    throw new Error("Only the owner can wipe this brain.");
  }

  const db = await getDb();
  const sourcesRes = await db
    .prepare(`SELECT id, storage_path, xai_file_id FROM brain_sources WHERE brain_id = ?`)
    .bind(ctx.brain.id)
    .all<{ id: string; storage_path: string; xai_file_id: string | null }>();

  await db
    .prepare(`UPDATE brain_facts SET source_id = NULL WHERE brain_id = ? AND status = 'booked'`)
    .bind(ctx.brain.id)
    .run();

  await db
    .prepare(
      `DELETE FROM brain_facts WHERE brain_id = ? AND status IN ('pending', 'booking', 'dismissed')`,
    )
    .bind(ctx.brain.id)
    .run();

  for (const source of sourcesRes.results ?? []) {
    try {
      await removeStorageObject(source.storage_path);
    } catch {
      // Continue.
    }
    await detachXaiSource(ctx.brain.xai_collection_id, source.xai_file_id);
  }

  await db.prepare(`DELETE FROM brain_sources WHERE brain_id = ?`).bind(ctx.brain.id).run();
  await db.prepare(`DELETE FROM brain_threads WHERE brain_id = ?`).bind(ctx.brain.id).run();
  await emptyStoragePrefix(ctx.brain.id);
  await recreateBrainCollection(ctx.brain);
  return { ok: true };
}

async function descendantPotIds(rootId: string): Promise<string[]> {
  const db = await getDb();
  const ids = [rootId];
  let frontier = [rootId];
  while (frontier.length) {
    const res = await db
      .prepare(`SELECT id FROM pots WHERE parent_pot_id IN (${placeholders(frontier.length)})`)
      .bind(...frontier)
      .all<{ id: string }>();
    const next = (res.results ?? []).map((row) => row.id);
    ids.push(...next);
    frontier = next;
  }
  return ids;
}

async function sweepBrainRow(brain: {
  id: string;
  xai_collection_id: string | null;
}): Promise<void> {
  const db = await getDb();
  const res = await db
    .prepare(`SELECT storage_path, xai_file_id FROM brain_sources WHERE brain_id = ?`)
    .bind(brain.id)
    .all<{ storage_path: string; xai_file_id: string | null }>();

  for (const source of res.results ?? []) {
    try {
      await removeStorageObject(source.storage_path);
    } catch {
      // Flag-off deletes still have to drop xAI storage.
    }
    await detachXaiSource(brain.xai_collection_id, source.xai_file_id);
  }
  await emptyStoragePrefix(brain.id);
  if (brain.xai_collection_id) {
    try {
      await deleteCollection(brain.xai_collection_id);
    } catch {
      // Cascade still runs after this hook.
    }
  }
}

/** Sweep Storage + xAI before the pot row (and its brain) cascade away. */
export async function onPotDeleted(potId: string): Promise<void> {
  const potIds = await descendantPotIds(potId);
  if (potIds.length === 0) return;
  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT id, xai_collection_id FROM jar_brains WHERE pot_id IN (${placeholders(potIds.length)})`,
    )
    .bind(...potIds)
    .all<{ id: string; xai_collection_id: string | null }>();
  for (const brain of res.results ?? []) {
    await sweepBrainRow(brain);
  }
}
