import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BrainContext } from "./access.server";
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

export async function wipeBrain(ctx: BrainContext): Promise<never> {
  if (ctx.resolved.link.role !== "owner") {
    throw new Error("Only the owner can wipe this brain.");
  }
  throw new Error("Wipe is not available yet.");
}
