import { supabaseAdmin } from "@/integrations/supabase/client.server";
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
  const { data, error } = await supabaseAdmin
    .from("brain_sources")
    .select(
      "id, filename, mime, byte_size, status, index_status, fact_count, truncated, error, created_at",
    )
    .eq("brain_id", ctx.brain.id)
    .order("created_at", { ascending: false });

  if (error) throw new Error("Couldn't load uploads.");
  return (data ?? []).map((row) => ({
    id: row.id,
    filename: row.filename,
    mime: row.mime,
    byteSize: row.byte_size,
    status: asSourceStatus(row.status),
    indexStatus: asIndexStatus(row.index_status),
    factCount: row.fact_count,
    truncated: row.truncated,
    error: row.error,
    createdAt: row.created_at,
  }));
}

async function removeStorageObject(path: string): Promise<void> {
  const { error } = await supabaseAdmin.storage.from("brain-sources").remove([path]);
  if (error) throw new Error("Couldn't remove the stored file.");
}

async function emptyStoragePrefix(brainId: string): Promise<void> {
  const { data: folders, error } = await supabaseAdmin.storage.from("brain-sources").list(brainId, {
    limit: 1000,
  });
  if (error || !folders) return;
  for (const folder of folders) {
    const prefix = `${brainId}/${folder.name}`;
    const { data: files } = await supabaseAdmin.storage.from("brain-sources").list(prefix, {
      limit: 1000,
    });
    const paths = (files ?? []).map((file) => `${prefix}/${file.name}`);
    if (paths.length) await supabaseAdmin.storage.from("brain-sources").remove(paths);
  }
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

  const { data: source, error } = await supabaseAdmin
    .from("brain_sources")
    .select("id, storage_path, xai_file_id")
    .eq("id", sourceId)
    .eq("brain_id", ctx.brain.id)
    .maybeSingle();
  if (error) throw new Error("Couldn't load that upload.");
  if (!source) throw new Error("Upload not found.");

  await supabaseAdmin
    .from("brain_facts")
    .delete()
    .eq("source_id", sourceId)
    .eq("brain_id", ctx.brain.id)
    .eq("status", "pending");

  await supabaseAdmin
    .from("brain_facts")
    .update({ source_id: null })
    .eq("source_id", sourceId)
    .eq("brain_id", ctx.brain.id);

  try {
    await removeStorageObject(source.storage_path);
  } catch {
    // Row still goes. Orphaned storage is worse than a leftover object we retry later.
  }
  await detachXaiSource(ctx.brain.xai_collection_id, source.xai_file_id);

  const { error: deleteError } = await supabaseAdmin
    .from("brain_sources")
    .delete()
    .eq("id", sourceId)
    .eq("brain_id", ctx.brain.id);
  if (deleteError) throw new Error("Couldn't delete that upload.");
  return { ok: true };
}

export async function wipeBrain(ctx: BrainContext): Promise<{ ok: true }> {
  if (ctx.resolved.link.role !== "owner") {
    throw new Error("Only the owner can wipe this brain.");
  }

  const { data: sources, error } = await supabaseAdmin
    .from("brain_sources")
    .select("id, storage_path, xai_file_id")
    .eq("brain_id", ctx.brain.id);
  if (error) throw new Error("Couldn't load uploads.");

  await supabaseAdmin
    .from("brain_facts")
    .update({ source_id: null })
    .eq("brain_id", ctx.brain.id)
    .eq("status", "booked");

  await supabaseAdmin
    .from("brain_facts")
    .delete()
    .eq("brain_id", ctx.brain.id)
    .in("status", ["pending", "booking", "dismissed"]);

  for (const source of sources ?? []) {
    try {
      await removeStorageObject(source.storage_path);
    } catch {
      // Continue. Collection recreate is the bill we care about.
    }
    await detachXaiSource(ctx.brain.xai_collection_id, source.xai_file_id);
  }

  await supabaseAdmin.from("brain_sources").delete().eq("brain_id", ctx.brain.id);
  await supabaseAdmin.from("brain_threads").delete().eq("brain_id", ctx.brain.id);
  await emptyStoragePrefix(ctx.brain.id);
  await recreateBrainCollection(ctx.brain);
  return { ok: true };
}

async function descendantPotIds(rootId: string): Promise<string[]> {
  const ids = [rootId];
  let frontier = [rootId];
  while (frontier.length) {
    const { data, error } = await supabaseAdmin
      .from("pots")
      .select("id")
      .in("parent_pot_id", frontier);
    if (error) throw new Error("Couldn't load jars to delete.");
    const next = (data ?? []).map((row) => row.id);
    ids.push(...next);
    frontier = next;
  }
  return ids;
}

async function sweepBrainRow(brain: {
  id: string;
  xai_collection_id: string | null;
}): Promise<void> {
  const { data: sources } = await supabaseAdmin
    .from("brain_sources")
    .select("storage_path, xai_file_id")
    .eq("brain_id", brain.id);
  for (const source of sources ?? []) {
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
      // Postgres cascade still runs after this hook.
    }
  }
}

/** Sweep Storage + xAI before the pot row (and its brain) cascade away. */
export async function onPotDeleted(potId: string): Promise<void> {
  const potIds = await descendantPotIds(potId);
  const { data: brains, error } = await supabaseAdmin
    .from("jar_brains")
    .select("id, xai_collection_id")
    .in("pot_id", potIds);
  if (error || !brains?.length) return;
  for (const brain of brains) {
    await sweepBrainRow(brain);
  }
}
