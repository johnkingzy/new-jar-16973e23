import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

export interface CloudflareEnv {
  DB?: D1Database;
  BRAIN_SOURCES?: R2Bucket;
  AUTH_SECRET?: string;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  XAI_API_KEY?: string;
  XAI_MANAGEMENT_API_KEY?: string;
  XAI_MODEL?: string;
  JAR_BRAIN_ENABLED?: string;
  JAR_BRAIN_ORIGINS?: string;
  JAR_BRAIN_POT_ALLOWLIST?: string;
  JAR_BRAIN_ROLLOUT_PCT?: string;
  [key: string]: unknown;
}

let cachedWorkersEnv: CloudflareEnv | null | undefined;

/**
 * Resolves the Cloudflare Workers `env` object from `cloudflare:workers` when
 * running in Workers or Vite/Nitro dev, falling back to `null` in Vitest/Node.
 */
export async function getCfEnv(): Promise<CloudflareEnv | null> {
  if (cachedWorkersEnv !== undefined) return cachedWorkersEnv;
  try {
    const mod = (await import("cloudflare:workers")) as { env?: CloudflareEnv };
    cachedWorkersEnv = mod?.env ?? null;
  } catch {
    cachedWorkersEnv = null;
  }
  return cachedWorkersEnv;
}

export async function getDb(): Promise<D1Database> {
  const cfEnv = await getCfEnv();
  if (!cfEnv?.DB) {
    throw new Error(
      "Missing Cloudflare D1 binding `DB`. Ensure wrangler.jsonc defines d1_databases with binding \"DB\".",
    );
  }
  return cfEnv.DB;
}

export async function getR2(): Promise<R2Bucket> {
  const cfEnv = await getCfEnv();
  if (!cfEnv?.BRAIN_SOURCES) {
    throw new Error(
      "Missing Cloudflare R2 binding `BRAIN_SOURCES`. Ensure wrangler.jsonc defines r2_buckets with binding \"BRAIN_SOURCES\".",
    );
  }
  return cfEnv.BRAIN_SOURCES;
}

export async function getEnvVar(name: string): Promise<string | undefined> {
  const cfEnv = await getCfEnv();
  const fromCf = cfEnv?.[name];
  if (typeof fromCf === "string" && fromCf.length > 0) return fromCf;
  const fromProcess = process.env[name];
  if (typeof fromProcess === "string" && fromProcess.length > 0) return fromProcess;
  return undefined;
}
