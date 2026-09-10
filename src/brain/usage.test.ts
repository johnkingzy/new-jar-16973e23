import { describe, expect, it } from "vitest";
import {
  DAILY_ALERT_USD,
  LONG_CONTEXT_TOKENS,
  estimateEventUsd,
  estimateUsd,
  isXaiError,
  tokenUsageFromPayload,
  toolNamesFromSteps,
} from "./usage.server";

describe("estimateUsd", () => {
  it("prices a quiet chat turn at about three cents", () => {
    const usd = estimateUsd({
      promptTokens: 8_000,
      reasoningTokens: 2_000,
      completionTokens: 800,
    });
    expect(usd).toBeCloseTo(0.0328, 4);
  });

  it("counts a documents/search call at $2.50 per thousand", () => {
    expect(estimateUsd({ searches: 1 })).toBeCloseTo(0.0025, 6);
    expect(
      estimateEventUsd({
        kind: "search",
        prompt_tokens: null,
        completion_tokens: null,
        reasoning_tokens: null,
      }),
    ).toBeCloseTo(0.0025, 6);
  });

  it("trips the $5/jar/day line after enough turns", () => {
    const turn = estimateUsd({
      promptTokens: 8_000,
      reasoningTokens: 2_000,
      completionTokens: 800,
    });
    expect(turn * 153).toBeGreaterThan(DAILY_ALERT_USD);
    expect(turn * 152).toBeLessThan(DAILY_ALERT_USD);
  });
});

describe("tokenUsageFromPayload", () => {
  it("reads reasoning out of completion details", () => {
    expect(
      tokenUsageFromPayload({
        usage: {
          prompt_tokens: 100,
          completion_tokens: 40,
          completion_tokens_details: { reasoning_tokens: 12 },
          prompt_tokens_details: { cached_tokens: 8 },
        },
      }),
    ).toEqual({
      promptTokens: 100,
      completionTokens: 40,
      reasoningTokens: 12,
      cachedTokens: 8,
    });
  });
});

describe("toolNamesFromSteps", () => {
  it("collects toolName from SDK steps", () => {
    expect(
      toolNamesFromSteps([
        { toolCalls: [{ toolName: "get_totals" }, { toolName: "query_facts" }] },
        { toolCalls: [{ toolName: "get_totals" }] },
      ]),
    ).toEqual(["get_totals", "query_facts"]);
  });
});

describe("isXaiError", () => {
  it("flags extract and collection failures", () => {
    expect(isXaiError(new Error("Extract failed (502): nope"))).toBe(true);
    expect(isXaiError(new Error("Couldn't create a collection (401)."))).toBe(true);
    expect(isXaiError(new Error("Sign in with your email first."))).toBe(false);
  });
});

describe("LONG_CONTEXT_TOKENS", () => {
  it("is the 150k surcharge warning", () => {
    expect(LONG_CONTEXT_TOKENS).toBe(150_000);
  });
});
