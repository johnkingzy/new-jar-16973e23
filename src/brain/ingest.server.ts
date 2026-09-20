import crypto from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BrainContext } from "./access.server";
import {
  addDocumentToCollection,
  ensureBrainCollection,
  getDocumentStatus,
  searchDocuments,
  uploadXaiFile,
  xaiFileExists,
} from "./collections.server";
import { insertExtractedFacts } from "./facts.server";
import { addTokenUsage, recordUsage, type TokenUsage } from "./usage.server";
import { extractFactsFromImage, extractFactsFromText } from "./xai.server";

const MAX_BYTES = 20_971_520;
const STALE_MS = 5 * 60 * 1000;
const TEXT_CHUNK = 12_000;
const INDEX_POLLS = 4;
const INDEX_POLL_MS = 2_000;
const EXTRACT_INDEX_QUERY =
  "money in money out payments deposits withdrawals transfers merchants amounts dates";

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

export async function enqueueIndexJob(sourceId: string): Promise<void> {
  const { data: existing } = await supabaseAdmin
    .from("brain_ingest_jobs")
    .select("id, status")
    .eq("source_id", sourceId)
    .eq("step", "index")
    .maybeSingle();
  if (existing) {
    if (existing.status === "queued" || existing.status === "running") return;
    const { error } = await supabaseAdmin
      .from("brain_ingest_jobs")
      .update({
        status: "queued",
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    if (error) throw new Error("Couldn't queue index.");
    return;
  }
  const { error } = await supabaseAdmin.from("brain_ingest_jobs").insert({
    source_id: sourceId,
    step: "index",
    status: "queued",
  });
  if (error && error.code !== "23505") throw new Error("Couldn't queue index.");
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
  const indexable = new Set([
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/json",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ]);
  if (indexable.has(mime)) {
    await enqueueIndexJob(sourceId);
  }
  return { sourceId, digest, reused: false };
}

export type JobRow = {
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

/** Prefers index when extract is waiting on collection chunks. */
export function pickIngestJob(
  jobs: JobRow[],
  now = Date.now(),
  staleMs = STALE_MS,
): JobRow | undefined {
  const staleBefore = new Date(now - staleMs).toISOString();
  const live = jobs.filter((job) => {
    if (job.status === "queued") return true;
    return job.status === "running" && job.updated_at < staleBefore;
  });
  return live.find((job) => job.step === "index") ?? live[0];
}

async function downloadSource(path: string): Promise<Uint8Array> {
  const { data, error } = await supabaseAdmin.storage.from("brain-sources").download(path);
  if (error || !data) throw new Error("Couldn't read the stored file.");
  return new Uint8Array(await data.arrayBuffer());
}

async function markSource(
  sourceId: string,
  patch: {
    status?: "queued" | "extracting" | "ready" | "failed";
    index_status?: "pending" | "ready" | "failed";
    error?: string | null;
    fact_count?: number;
    truncated?: boolean;
    xai_file_id?: string;
  },
): Promise<void> {
  await supabaseAdmin.from("brain_sources").update(patch).eq("id", sourceId);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function noteIngest(
  ctx: BrainContext,
  result: IngestResult,
  usage?: TokenUsage,
): Promise<void> {
  await recordUsage({
    brainId: ctx.brain.id,
    userId: ctx.userId,
    potId: ctx.scope.id,
    kind: "ingest",
    model: "grok-4.6",
    usage,
    ok:
      result.status === "ready" ||
      result.status === "indexing" ||
      result.status === "waiting_for_index",
    evt: "brain.ingest.finish",
  });
}

async function finishExtractFromText(
  ctx: BrainContext,
  sourceId: string,
  factCountStart: number,
  text: string,
): Promise<IngestResult> {
  let occurrence = 0;
  let inserted = 0;
  let truncated = false;
  let usage: TokenUsage = {};
  const pages = Math.min(4, Math.max(1, Math.ceil(text.length / TEXT_CHUNK)));
  for (let i = 0; i < pages; i += 1) {
    const chunk = text.slice(i * TEXT_CHUNK, (i + 1) * TEXT_CHUNK);
    const extracted = await extractFactsFromText(chunk);
    usage = addTokenUsage(usage, extracted.usage);
    const result = await insertExtractedFacts(
      ctx,
      sourceId,
      extracted.result.facts,
      occurrence,
      ctx.resolved.pot.currency,
    );
    occurrence = result.nextOccurrence;
    inserted += result.inserted;
    if (extracted.result.truncated || extracted.result.facts.length === 256) truncated = true;
    if (extracted.result.facts.length < 256 && i === pages - 1) {
      truncated = truncated || extracted.result.truncated;
    }
  }
  if (text.length > pages * TEXT_CHUNK) truncated = true;

  const factCount = factCountStart + inserted;
  await markSource(sourceId, {
    status: factCount > 0 ? "ready" : "failed",
    fact_count: factCount,
    truncated,
    error: factCount > 0 ? null : "No line items found.",
  });
  const done: IngestResult = {
    sourceId,
    step: "extract",
    status: factCount > 0 ? "ready" : "failed",
    factCount,
    ...(factCount > 0 ? {} : { error: "No line items found." }),
  };
  await noteIngest(ctx, done, usage);
  return done;
}

async function extractFromIndexed(
  ctx: BrainContext,
  source: { id: string; fact_count: number; xai_file_id: string | null },
): Promise<IngestResult> {
  const collectionId = ctx.brain.xai_collection_id;
  if (!collectionId || !source.xai_file_id) {
    await markSource(source.id, { status: "failed", error: "index failed; no local text" });
    return {
      sourceId: source.id,
      step: "extract",
      status: "failed",
      error: "index failed; no local text",
    };
  }
  const matches = await searchDocuments({
    query: EXTRACT_INDEX_QUERY,
    collectionIds: [collectionId],
    limit: 8,
  });
  const text = matches
    .filter((match) => match.file_id === source.xai_file_id)
    .map((match) => match.chunk_content)
    .join("\n\n")
    .trim();
  if (!text) {
    await markSource(source.id, { status: "failed", error: "No line items found." });
    return {
      sourceId: source.id,
      step: "extract",
      status: "failed",
      error: "No line items found.",
    };
  }
  return finishExtractFromText(ctx, source.id, source.fact_count, text);
}

async function waitForIndex(
  ctx: BrainContext,
  source: { id: string; index_status: string; xai_file_id: string | null; fact_count: number },
): Promise<IngestResult> {
  if (source.index_status === "failed") {
    await markSource(source.id, { status: "failed", error: "index failed; no local text" });
    return {
      sourceId: source.id,
      step: "extract",
      status: "failed",
      error: "index failed; no local text",
    };
  }
  if (source.index_status === "ready") {
    return extractFromIndexed(ctx, source);
  }
  await enqueueIndexJob(source.id);
  await markSource(source.id, { status: "queued" });
  return { sourceId: source.id, step: "extract", status: "waiting_for_index" };
}

async function runExtract(ctx: BrainContext, sourceId: string): Promise<IngestResult> {
  const { data: source, error } = await supabaseAdmin
    .from("brain_sources")
    .select("id, mime, storage_path, fact_count, truncated, index_status, xai_file_id")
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
      extracted.result.facts,
      0,
      ctx.resolved.pot.currency,
    );
    const factCount = source.fact_count + inserted;
    await markSource(sourceId, {
      status: "ready",
      fact_count: factCount,
      truncated: extracted.result.truncated,
    });
    const done: IngestResult = { sourceId, step: "extract", status: "ready", factCount };
    await noteIngest(ctx, done, extracted.usage);
    return done;
  }

  if (mime === "text/plain" || mime === "text/csv" || mime === "application/json") {
    text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } else if (mime === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const extracted = await extractText(pdf, { mergePages: true });
    text = Array.isArray(extracted.text) ? extracted.text.join("\n") : extracted.text;
  } else if (mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    return waitForIndex(ctx, source);
  }

  text = text.trim();
  if (!text) return waitForIndex(ctx, source);

  return finishExtractFromText(ctx, sourceId, source.fact_count, text);
}

async function ensureSourceFile(source: {
  id: string;
  filename: string;
  mime: string;
  storage_path: string;
  xai_file_id: string | null;
}): Promise<string> {
  if (source.xai_file_id && (await xaiFileExists(source.xai_file_id))) {
    return source.xai_file_id;
  }
  const bytes = await downloadSource(source.storage_path);
  const fileId = await uploadXaiFile({ name: source.filename, type: source.mime, bytes });
  await markSource(source.id, { xai_file_id: fileId });
  return fileId;
}

async function runIndex(ctx: BrainContext, sourceId: string): Promise<IngestResult> {
  const { data: source, error } = await supabaseAdmin
    .from("brain_sources")
    .select("id, filename, mime, storage_path, xai_file_id, index_status")
    .eq("id", sourceId)
    .eq("brain_id", ctx.brain.id)
    .maybeSingle();
  if (error || !source) throw new Error("Upload not found.");

  const collectionId = await ensureBrainCollection(ctx.brain);
  const fileId = await ensureSourceFile(source);
  await addDocumentToCollection(collectionId, fileId);

  for (let i = 0; i < INDEX_POLLS; i += 1) {
    const doc = await getDocumentStatus(collectionId, fileId);
    if (doc.status === "DOCUMENT_STATUS_PROCESSED") {
      await markSource(sourceId, { index_status: "ready" });
      return { sourceId, step: "index", status: "ready" };
    }
    if (doc.status === "DOCUMENT_STATUS_FAILED") {
      await markSource(sourceId, {
        index_status: "failed",
        error: doc.error ?? "Index failed.",
      });
      return {
        sourceId,
        step: "index",
        status: "failed",
        error: doc.error ?? "Index failed.",
      };
    }
    if (i < INDEX_POLLS - 1) await sleep(INDEX_POLL_MS);
  }

  return { sourceId, step: "index", status: "indexing" };
}

export async function runIngestStep(
  ctx: BrainContext,
  sourceId?: string | undefined,
): Promise<IngestResult> {
  let query = supabaseAdmin
    .from("brain_ingest_jobs")
    .select("id, source_id, step, status, attempts, updated_at")
    .in("status", ["queued", "running"])
    .order("created_at", { ascending: true })
    .limit(20);

  if (sourceId) query = query.eq("source_id", sourceId);

  const { data: jobs, error } = await query;
  if (error) throw new Error("Couldn't load ingest jobs.");

  const candidate = pickIngestJob((jobs ?? []) as JobRow[]);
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
    return { sourceId: candidate.source_id, step: candidate.step, status: "busy" };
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
    if (candidate.step === "extract") {
      await markSource(candidate.source_id, { status: "failed", error: "Too many attempts." });
    } else {
      await markSource(candidate.source_id, {
        index_status: "failed",
        error: "Too many attempts.",
      });
    }
    return {
      sourceId: candidate.source_id,
      step: candidate.step,
      status: "failed",
      error: "Too many attempts.",
    };
  }

  try {
    const result =
      candidate.step === "index"
        ? await runIndex(ctx, candidate.source_id)
        : await runExtract(ctx, candidate.source_id);
    const hold = result.status === "waiting_for_index" || result.status === "indexing";
    const done = result.status === "ready" || result.status === "failed";
    await supabaseAdmin
      .from("brain_ingest_jobs")
      .update({
        status: done ? (result.status === "ready" ? "done" : "failed") : "queued",
        attempts: hold ? candidate.attempts : claimed.attempts,
        last_error: result.error ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", candidate.id);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ingest failed.";
    await supabaseAdmin
      .from("brain_ingest_jobs")
      .update({
        status: claimed.attempts >= 5 ? "failed" : "queued",
        last_error: message,
        updated_at: new Date().toISOString(),
      })
      .eq("id", candidate.id);
    if (claimed.attempts >= 5) {
      if (candidate.step === "extract") {
        await markSource(candidate.source_id, { status: "failed", error: message });
      } else {
        await markSource(candidate.source_id, { index_status: "failed", error: message });
      }
    }
    return {
      sourceId: candidate.source_id,
      step: candidate.step,
      status: "failed",
      error: message,
    };
  }
}
