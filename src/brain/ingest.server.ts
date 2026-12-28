import crypto from "node:crypto";
import { getDb, getR2 } from "@/lib/cf-env.server";
import { fromBool, isUniqueViolation } from "@/db/mappers";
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
  const db = await getDb();
  try {
    await db
      .prepare(
        `INSERT INTO brain_ingest_jobs (id, source_id, step, status)
         VALUES (?, ?, 'extract', 'queued')`,
      )
      .bind(crypto.randomUUID(), sourceId)
      .run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw new Error("Couldn't queue extract.");
  }
}

export async function enqueueIndexJob(sourceId: string): Promise<void> {
  const db = await getDb();
  const existing = await db
    .prepare(`SELECT id, status FROM brain_ingest_jobs WHERE source_id = ? AND step = 'index' LIMIT 1`)
    .bind(sourceId)
    .first<{ id: string; status: string }>();

  if (existing) {
    if (existing.status === "queued" || existing.status === "running") return;
    await db
      .prepare(
        `UPDATE brain_ingest_jobs SET status = 'queued', last_error = NULL, updated_at = ? WHERE id = ?`,
      )
      .bind(new Date().toISOString(), existing.id)
      .run();
    return;
  }

  try {
    await db
      .prepare(
        `INSERT INTO brain_ingest_jobs (id, source_id, step, status)
         VALUES (?, ?, 'index', 'queued')`,
      )
      .bind(crypto.randomUUID(), sourceId)
      .run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw new Error("Couldn't queue index.");
  }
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

  const db = await getDb();
  const digest = sha256Bytes(file.bytes);
  const existing = await db
    .prepare(`SELECT id FROM brain_sources WHERE brain_id = ? AND sha256 = ? LIMIT 1`)
    .bind(ctx.brain.id, digest)
    .first<{ id: string }>();
  if (existing) return { sourceId: existing.id, digest, reused: true };

  const sourceId = crypto.randomUUID();
  const filename = safeFilename(file.name);
  const storagePath = `${ctx.brain.id}/${sourceId}/${filename}`;

  const r2 = await getR2();
  try {
    await r2.put(storagePath, file.bytes, { httpMetadata: { contentType: mime } });
  } catch {
    throw new Error("Couldn't store that file.");
  }

  try {
    await db
      .prepare(
        `INSERT INTO brain_sources
         (id, brain_id, uploaded_by, filename, mime, byte_size, sha256, storage_path, status, index_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'pending')`,
      )
      .bind(
        sourceId,
        ctx.brain.id,
        ctx.userId,
        filename,
        mime,
        file.bytes.byteLength,
        digest,
        storagePath,
      )
      .run();
  } catch (err) {
    if (isUniqueViolation(err)) {
      const raced = await db
        .prepare(`SELECT id FROM brain_sources WHERE brain_id = ? AND sha256 = ? LIMIT 1`)
        .bind(ctx.brain.id, digest)
        .first<{ id: string }>();
      if (raced) return { sourceId: raced.id, digest, reused: true };
    }
    throw new Error("Couldn't save that upload.");
  }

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
  const r2 = await getR2();
  const obj = await r2.get(path);
  if (!obj) throw new Error("Couldn't read the stored file.");
  return new Uint8Array(await obj.arrayBuffer());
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
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.status !== undefined) {
    sets.push("status = ?");
    params.push(patch.status);
  }
  if (patch.index_status !== undefined) {
    sets.push("index_status = ?");
    params.push(patch.index_status);
  }
  if (patch.error !== undefined) {
    sets.push("error = ?");
    params.push(patch.error);
  }
  if (patch.fact_count !== undefined) {
    sets.push("fact_count = ?");
    params.push(patch.fact_count);
  }
  if (patch.truncated !== undefined) {
    sets.push("truncated = ?");
    params.push(fromBool(patch.truncated));
  }
  if (patch.xai_file_id !== undefined) {
    sets.push("xai_file_id = ?");
    params.push(patch.xai_file_id);
  }
  if (sets.length === 0) return;

  const db = await getDb();
  await db
    .prepare(`UPDATE brain_sources SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...params, sourceId)
    .run();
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
  const db = await getDb();
  const source = await db
    .prepare(
      `SELECT id, mime, storage_path, fact_count, truncated, index_status, xai_file_id
       FROM brain_sources
       WHERE id = ? AND brain_id = ?
       LIMIT 1`,
    )
    .bind(sourceId, ctx.brain.id)
    .first<{
      id: string;
      mime: string;
      storage_path: string;
      fact_count: number;
      truncated: number;
      index_status: string;
      xai_file_id: string | null;
    }>();

  if (!source) throw new Error("Upload not found.");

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
  const db = await getDb();
  const source = await db
    .prepare(
      `SELECT id, filename, mime, storage_path, xai_file_id, index_status
       FROM brain_sources
       WHERE id = ? AND brain_id = ?
       LIMIT 1`,
    )
    .bind(sourceId, ctx.brain.id)
    .first<{
      id: string;
      filename: string;
      mime: string;
      storage_path: string;
      xai_file_id: string | null;
      index_status: string;
    }>();

  if (!source) throw new Error("Upload not found.");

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
  const db = await getDb();
  const jobsRes = sourceId
    ? await db
        .prepare(
          `SELECT id, source_id, step, status, attempts, updated_at
           FROM brain_ingest_jobs
           WHERE source_id = ? AND status IN ('queued', 'running')
           ORDER BY created_at ASC
           LIMIT 20`,
        )
        .bind(sourceId)
        .all<JobRow>()
    : await db
        .prepare(
          `SELECT id, source_id, step, status, attempts, updated_at
           FROM brain_ingest_jobs
           WHERE status IN ('queued', 'running')
           ORDER BY created_at ASC
           LIMIT 20`,
        )
        .all<JobRow>();

  const candidate = pickIngestJob(jobsRes.results ?? []);
  if (!candidate) {
    return { sourceId: sourceId ?? "", step: "extract", status: "idle" };
  }

  const claimed = await db
    .prepare(
      `UPDATE brain_ingest_jobs
       SET status = 'running', attempts = ?, updated_at = ?
       WHERE id = ? AND status IN ('queued', 'running')
       RETURNING id, attempts`,
    )
    .bind(candidate.attempts + 1, new Date().toISOString(), candidate.id)
    .first<{ id: string; attempts: number }>();

  if (!claimed) {
    return { sourceId: candidate.source_id, step: candidate.step, status: "busy" };
  }

  if (claimed.attempts > 5) {
    await db
      .prepare(
        `UPDATE brain_ingest_jobs
         SET status = 'failed', last_error = 'Too many attempts.', updated_at = ?
         WHERE id = ?`,
      )
      .bind(new Date().toISOString(), candidate.id)
      .run();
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
    await db
      .prepare(
        `UPDATE brain_ingest_jobs
         SET status = ?, attempts = ?, last_error = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        done ? (result.status === "ready" ? "done" : "failed") : "queued",
        hold ? candidate.attempts : claimed.attempts,
        result.error ?? null,
        new Date().toISOString(),
        candidate.id,
      )
      .run();
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ingest failed.";
    await db
      .prepare(
        `UPDATE brain_ingest_jobs
         SET status = ?, last_error = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        claimed.attempts >= 5 ? "failed" : "queued",
        message,
        new Date().toISOString(),
        candidate.id,
      )
      .run();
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
