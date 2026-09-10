import crypto from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BrainContext } from "./access.server";
import { insertExtractedFacts } from "./facts.server";
import { extractFactsFromImage, extractFactsFromText } from "./xai.server";

const MAX_BYTES = 20_971_520;
const STALE_MS = 5 * 60 * 1000;
const TEXT_CHUNK = 12_000;

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "text/csv",
  "text/plain",
  "application/json",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export type UploadResult = { sourceId: string; digest: string; reused: boolean };

export function safeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "file";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return cleaned || "file";
}

export function mimeAllowed(mime: string): boolean {
  return ALLOWED_MIME.has(mime);
}

export function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function enqueueExtractJob(sourceId: string): Promise<void> {
  const { error } = await supabaseAdmin.from("brain_ingest_jobs").insert({
    source_id: sourceId,
    step: "extract",
    status: "queued",
  });
  if (error && error.code !== "23505") throw new Error("Couldn't queue extract.");
}

export async function storeUpload(
  ctx: BrainContext,
  file: { name: string; type: string; bytes: Uint8Array },
): Promise<UploadResult> {
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_BYTES) {
    throw Object.assign(new Error("File must be between 1 byte and 20MB."), { status: 413 });
  }
  const mime = file.type || "application/octet-stream";
  if (!mimeAllowed(mime)) {
    throw new Error("That file type is not supported.");
  }

  const digest = sha256Bytes(file.bytes);
  const { data: existing } = await supabaseAdmin
    .from("brain_sources")
    .select("id")
    .eq("brain_id", ctx.brain.id)
    .eq("sha256", digest)
    .maybeSingle();
  if (existing) return { sourceId: existing.id, digest, reused: true };

  const sourceId = crypto.randomUUID();
  const filename = safeFilename(file.name);
  const storagePath = `${ctx.brain.id}/${sourceId}/${filename}`;

  const { error: storageError } = await supabaseAdmin.storage
    .from("brain-sources")
    .upload(storagePath, file.bytes, { contentType: mime, upsert: false });
  if (storageError) throw new Error("Couldn't store that file.");

  const { error: insertError } = await supabaseAdmin.from("brain_sources").insert({
    id: sourceId,
    brain_id: ctx.brain.id,
    uploaded_by: ctx.userId,
    filename,
    mime,
    byte_size: file.bytes.byteLength,
    sha256: digest,
    storage_path: storagePath,
    status: "queued",
    index_status: "pending",
  });
  if (insertError?.code === "23505") {
    const { data: raced } = await supabaseAdmin
      .from("brain_sources")
      .select("id")
      .eq("brain_id", ctx.brain.id)
      .eq("sha256", digest)
      .maybeSingle();
    if (raced) return { sourceId: raced.id, digest, reused: true };
    throw new Error("Couldn't save that upload.");
  }
  if (insertError) throw new Error("Couldn't save that upload.");

  await enqueueExtractJob(sourceId);
  return { sourceId, digest, reused: false };
}

type JobRow = {
  id: string;
  source_id: string;
  step: "extract" | "index";
  status: string;
  attempts: number;
  updated_at: string;
};

export type IngestResult = {
  sourceId: string;
  step: "extract" | "index";
  status: string;
  factCount?: number;
  error?: string;
};

async function downloadSource(path: string): Promise<Uint8Array> {
  const { data, error } = await supabaseAdmin.storage.from("brain-sources").download(path);
  if (error || !data) throw new Error("Couldn't read the stored file.");
  return new Uint8Array(await data.arrayBuffer());
}

async function markSource(
  sourceId: string,
  patch: {
    status?: "queued" | "extracting" | "ready" | "failed";
    error?: string | null;
    fact_count?: number;
    truncated?: boolean;
  },
): Promise<void> {
  await supabaseAdmin.from("brain_sources").update(patch).eq("id", sourceId);
}

async function runExtract(ctx: BrainContext, sourceId: string): Promise<IngestResult> {
  const { data: source, error } = await supabaseAdmin
    .from("brain_sources")
    .select("id, mime, storage_path, fact_count, truncated")
    .eq("id", sourceId)
    .eq("brain_id", ctx.brain.id)
    .maybeSingle();
  if (error || !source) throw new Error("Upload not found.");

  await markSource(sourceId, { status: "extracting", error: null });

  const bytes = await downloadSource(source.storage_path);
  const mime = source.mime;
  let text = "";

  if (mime === "image/jpeg" || mime === "image/png") {
    const extracted = await extractFactsFromImage(mime, bytes);
    const { inserted } = await insertExtractedFacts(
      ctx,
      sourceId,
      extracted.facts,
      0,
      ctx.resolved.pot.currency,
    );
    const factCount = source.fact_count + inserted;
    await markSource(sourceId, {
      status: "ready",
      fact_count: factCount,
      truncated: extracted.truncated,
    });
    return { sourceId, step: "extract", status: "ready", factCount };
  }

  if (mime === "text/plain" || mime === "text/csv" || mime === "application/json") {
    text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } else if (mime === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const extracted = await extractText(pdf, { mergePages: true });
    text = Array.isArray(extracted.text) ? extracted.text.join("\n") : extracted.text;
  } else if (mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    await supabaseAdmin.from("brain_ingest_jobs").insert({
      source_id: sourceId,
      step: "index",
      status: "queued",
    });
    await markSource(sourceId, { status: "queued" });
    return { sourceId, step: "extract", status: "waiting_for_index" };
  }

  text = text.trim();
  if (!text) {
    await supabaseAdmin.from("brain_ingest_jobs").insert({
      source_id: sourceId,
      step: "index",
      status: "queued",
    });
    await markSource(sourceId, { status: "queued" });
    return { sourceId, step: "extract", status: "waiting_for_index" };
  }

  let occurrence = 0;
  let inserted = 0;
  let truncated = false;
  const pages = Math.min(4, Math.max(1, Math.ceil(text.length / TEXT_CHUNK)));
  for (let i = 0; i < pages; i += 1) {
    const chunk = text.slice(i * TEXT_CHUNK, (i + 1) * TEXT_CHUNK);
    const extracted = await extractFactsFromText(chunk);
    const result = await insertExtractedFacts(
      ctx,
      sourceId,
      extracted.facts,
      occurrence,
      ctx.resolved.pot.currency,
    );
    occurrence = result.nextOccurrence;
    inserted += result.inserted;
    if (extracted.truncated || extracted.facts.length === 256) truncated = true;
    if (extracted.facts.length < 256 && i === pages - 1)
      truncated = truncated || extracted.truncated;
  }
  if (text.length > pages * TEXT_CHUNK) truncated = true;

  const factCount = source.fact_count + inserted;
  await markSource(sourceId, {
    status: factCount > 0 ? "ready" : "failed",
    fact_count: factCount,
    truncated,
    error: factCount > 0 ? null : "No line items found.",
  });
  return {
    sourceId,
    step: "extract",
    status: factCount > 0 ? "ready" : "failed",
    factCount,
    ...(factCount > 0 ? {} : { error: "No line items found." }),
  };
}

export async function runIngestStep(
  ctx: BrainContext,
  sourceId?: string | undefined,
): Promise<IngestResult> {
  let query = supabaseAdmin
    .from("brain_ingest_jobs")
    .select("id, source_id, step, status, attempts, updated_at")
    .eq("step", "extract")
    .in("status", ["queued", "running"])
    .order("created_at", { ascending: true })
    .limit(20);

  if (sourceId) query = query.eq("source_id", sourceId);

  const { data: jobs, error } = await query;
  if (error) throw new Error("Couldn't load ingest jobs.");

  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const candidate = (jobs ?? []).find((job) => {
    if (job.status === "queued") return true;
    return job.status === "running" && job.updated_at < staleBefore;
  }) as JobRow | undefined;

  if (!candidate) {
    return { sourceId: sourceId ?? "", step: "extract", status: "idle" };
  }

  const { data: claimed } = await supabaseAdmin
    .from("brain_ingest_jobs")
    .update({
      status: "running",
      attempts: candidate.attempts + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", candidate.id)
    .in("status", ["queued", "running"])
    .select("id, attempts")
    .maybeSingle();

  if (!claimed) {
    return { sourceId: candidate.source_id, step: "extract", status: "busy" };
  }

  if (claimed.attempts > 5) {
    await supabaseAdmin
      .from("brain_ingest_jobs")
      .update({
        status: "failed",
        last_error: "Too many attempts.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", candidate.id);
    await markSource(candidate.source_id, { status: "failed", error: "Too many attempts." });
    return {
      sourceId: candidate.source_id,
      step: "extract",
      status: "failed",
      error: "Too many attempts.",
    };
  }

  try {
    const result = await runExtract(ctx, candidate.source_id);
    const done = result.status === "ready" || result.status === "failed";
    await supabaseAdmin
      .from("brain_ingest_jobs")
      .update({
        status: done ? (result.status === "ready" ? "done" : "failed") : "queued",
        last_error: result.error ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", candidate.id);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extract failed.";
    await supabaseAdmin
      .from("brain_ingest_jobs")
      .update({
        status: claimed.attempts >= 5 ? "failed" : "queued",
        last_error: message,
        updated_at: new Date().toISOString(),
      })
      .eq("id", candidate.id);
    if (claimed.attempts >= 5) {
      await markSource(candidate.source_id, { status: "failed", error: message });
    }
    return { sourceId: candidate.source_id, step: "extract", status: "failed", error: message };
  }
}
