/**
 * JSON logs plus brain_usage_events. v1 alerts are log lines, not a dashboard.
 *
 * grok-4.6 list price used for the $5/jar/day tripwire: $2 / $6 per million
 * input / output. Reasoning tokens bill as output. Search is $2.50 / 1k.
 * Do not put statement text or prompts in these rows.
 */
import { getDb } from "@/lib/cf-env.server";
import { BrainRateLimitError } from "./rate-limit.server";

export const INPUT_USD_PER_MILLION = 2;
export const OUTPUT_USD_PER_MILLION = 6;
export const SEARCH_USD = 0.0025;
export const DAILY_ALERT_USD = 5;
export const LONG_CONTEXT_TOKENS = 150_000;

export type UsageKind = "chat" | "upload" | "ingest" | "search";

export type TokenUsage = {
  promptTokens?: number | undefined;
  completionTokens?: number | undefined;
  reasoningTokens?: number | undefined;
  cachedTokens?: number | undefined;
};

export function estimateUsd(input: {
  promptTokens?: number | null | undefined;
  completionTokens?: number | null | undefined;
  reasoningTokens?: number | null | undefined;
  searches?: number | undefined;
}): number {
  const prompt = input.promptTokens ?? 0;
  const output = (input.completionTokens ?? 0) + (input.reasoningTokens ?? 0);
  return (
    (prompt / 1_000_000) * INPUT_USD_PER_MILLION +
    (output / 1_000_000) * OUTPUT_USD_PER_MILLION +
    (input.searches ?? 0) * SEARCH_USD
  );
}

export function estimateEventUsd(row: {
  kind: string;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reasoning_tokens: number | null;
}): number {
  if (row.kind === "search") return SEARCH_USD;
  return estimateUsd({
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    reasoningTokens: row.reasoning_tokens,
  });
}

export function logBrainEvent(evt: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ evt, ...fields, ts: new Date().toISOString() }));
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function tokenUsageFromPayload(payload: unknown): TokenUsage {
  if (!payload || typeof payload !== "object" || !("usage" in payload)) return {};
  const raw = (payload as { usage?: Record<string, unknown> }).usage;
  if (!raw) return {};
  const details =
    raw["completion_tokens_details"] && typeof raw["completion_tokens_details"] === "object"
      ? (raw["completion_tokens_details"] as Record<string, unknown>)
      : {};
  const promptDetails =
    raw["prompt_tokens_details"] && typeof raw["prompt_tokens_details"] === "object"
      ? (raw["prompt_tokens_details"] as Record<string, unknown>)
      : {};
  const usage: TokenUsage = {};
  const prompt = num(raw["prompt_tokens"] ?? raw["input_tokens"]);
  const completion = num(raw["completion_tokens"] ?? raw["output_tokens"]);
  const reasoning = num(details["reasoning_tokens"] ?? raw["reasoning_tokens"]);
  const cached = num(promptDetails["cached_tokens"] ?? raw["cached_tokens"]);
  if (prompt) usage.promptTokens = prompt;
  if (completion) usage.completionTokens = completion;
  if (reasoning) usage.reasoningTokens = reasoning;
  if (cached) usage.cachedTokens = cached;
  return usage;
}

export function addTokenUsage(left: TokenUsage, right: TokenUsage): TokenUsage {
  const next: TokenUsage = {};
  const prompt = (left.promptTokens ?? 0) + (right.promptTokens ?? 0);
  const completion = (left.completionTokens ?? 0) + (right.completionTokens ?? 0);
  const reasoning = (left.reasoningTokens ?? 0) + (right.reasoningTokens ?? 0);
  const cached = (left.cachedTokens ?? 0) + (right.cachedTokens ?? 0);
  if (prompt) next.promptTokens = prompt;
  if (completion) next.completionTokens = completion;
  if (reasoning) next.reasoningTokens = reasoning;
  if (cached) next.cachedTokens = cached;
  return next;
}

export function toolNamesFromSteps(steps: unknown[] | undefined): string[] {
  if (!steps) return [];
  const names = new Set<string>();
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const rec = step as Record<string, unknown>;
    const calls = rec["toolCalls"] ?? rec["tool_calls"];
    if (!Array.isArray(calls)) continue;
    for (const call of calls) {
      if (!call || typeof call !== "object") continue;
      const name =
        (call as Record<string, unknown>)["toolName"] ??
        (call as Record<string, unknown>)["tool_name"];
      if (typeof name === "string" && name) names.add(name);
    }
  }
  return [...names];
}

export function isXaiError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /Extract failed|Document search failed|Couldn't (create a collection|upload the file to xAI|add the file to the collection|delete collection|check that file)/i.test(
    message,
  );
}

export function logBrainFailure(
  err: unknown,
  ctx?: { brain: { id: string }; userId: string; scope?: { id: string } } | undefined,
): void {
  const fields: Record<string, unknown> = {
    ok: false,
    ...(ctx ? { brain_id: ctx.brain.id, user_id: ctx.userId } : {}),
    ...(ctx?.scope ? { pot_id: ctx.scope.id } : {}),
  };
  if (err instanceof BrainRateLimitError) {
    logBrainEvent("brain.rate_limited", fields);
    return;
  }
  if (isXaiError(err)) {
    const message = err instanceof Error ? err.message : "xAI error";
    logBrainEvent("brain.xai_error", { ...fields, error: message.slice(0, 180) });
  }
}

async function maybeAlertDailyCost(brainId: string): Promise<void> {
  const db = await getDb();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const res = await db
    .prepare(
      `SELECT kind, prompt_tokens, completion_tokens, reasoning_tokens
       FROM brain_usage_events
       WHERE brain_id = ? AND created_at >= ?`,
    )
    .bind(brainId, since)
    .all<{
      kind: string;
      prompt_tokens: number | null;
      completion_tokens: number | null;
      reasoning_tokens: number | null;
    }>();
  const data = res.results ?? [];
  const usd = data.reduce((sum, row) => sum + estimateEventUsd(row), 0);
  if (usd > DAILY_ALERT_USD) {
    logBrainEvent("brain.cost.alert", {
      brain_id: brainId,
      usd: Number(usd.toFixed(4)),
      window: "24h",
      threshold: DAILY_ALERT_USD,
    });
  }
}

export async function recordUsage(input: {
  brainId: string;
  userId: string;
  potId?: string | undefined;
  kind: UsageKind;
  model?: string | undefined;
  usage?: TokenUsage | undefined;
  toolSteps?: number | undefined;
  tools?: string[] | undefined;
  ms?: number | undefined;
  ok?: boolean | undefined;
  evt?: string | undefined;
}): Promise<void> {
  const usage = input.usage ?? {};
  try {
    const db = await getDb();
    await db
      .prepare(
        `INSERT INTO brain_usage_events
         (id, brain_id, user_id, kind, model, prompt_tokens, completion_tokens, reasoning_tokens, cached_tokens, tool_steps)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        input.brainId,
        input.userId,
        input.kind,
        input.model ?? null,
        usage.promptTokens ?? null,
        usage.completionTokens ?? null,
        usage.reasoningTokens ?? null,
        usage.cachedTokens ?? null,
        input.toolSteps ?? null,
      )
      .run();
  } catch {
    logBrainEvent("brain.usage.persist_failed", { brain_id: input.brainId, kind: input.kind });
  }

  const evt = input.evt ?? `brain.${input.kind}.finish`;
  logBrainEvent(evt, {
    brain_id: input.brainId,
    user_id: input.userId,
    ...(input.potId ? { pot_id: input.potId } : {}),
    ...(input.model ? { model: input.model } : {}),
    prompt_tokens: usage.promptTokens ?? 0,
    completion_tokens: usage.completionTokens ?? 0,
    cached_tokens: usage.cachedTokens ?? 0,
    reasoning_tokens: usage.reasoningTokens ?? 0,
    steps: input.toolSteps ?? 0,
    ...(input.tools ? { tools: input.tools } : {}),
    ...(input.ms != null ? { ms: input.ms } : {}),
    usd: Number(
      estimateUsd({
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        reasoningTokens: usage.reasoningTokens,
        searches: input.kind === "search" ? 1 : 0,
      }).toFixed(6),
    ),
    ok: input.ok ?? true,
  });

  if ((usage.promptTokens ?? 0) > LONG_CONTEXT_TOKENS) {
    logBrainEvent("brain.chat.long_context", {
      brain_id: input.brainId,
      prompt_tokens: usage.promptTokens,
      ...(input.tools ? { tools: input.tools } : {}),
    });
  }

  try {
    await maybeAlertDailyCost(input.brainId);
  } catch {
    // Alert is best-effort. A failed select must not fail the chat.
  }
}
