/**
 * Direct xAI HTTP for extract. Chat will use @ai-sdk/xai later. Never attach
 * input_file here: that turns on agentic attachment_search.
 */
import { extractResultSchema, type ExtractResult } from "./extract-schema";
import { tokenUsageFromPayload, type TokenUsage } from "./usage.server";

export type ExtractCall = { result: ExtractResult; usage: TokenUsage };

const EXTRACT_PROMPT = `Extract each money-in and money-out line from the document text.
Ignore running balances, opening/closing totals, and summary rows.
Dates as YYYY-MM-DD. Amounts as major units (45.00, not 4500).
direction "in" is money received, "out" is spent or paid.
If a line is ambiguous, skip it.`;

function apiKey(): string {
  const key = process.env["XAI_API_KEY"];
  if (!key) throw new Error("XAI_API_KEY is not set.");
  return key;
}

async function completeJson(messages: unknown[]): Promise<ExtractCall> {
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "grok-4.6",
      reasoning_effort: "medium",
      messages,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "extract_result",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              facts: {
                type: "array",
                maxItems: 256,
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    direction: { type: "string", enum: ["in", "out"] },
                    amount_major: { type: "number" },
                    currency: { type: ["string", "null"] },
                    entry_date: { type: "string" },
                    merchant: { type: ["string", "null"] },
                    note: { type: ["string", "null"] },
                    account_hint: { type: ["string", "null"] },
                  },
                  required: [
                    "direction",
                    "amount_major",
                    "currency",
                    "entry_date",
                    "merchant",
                    "note",
                    "account_hint",
                  ],
                },
              },
              document_kind: {
                type: "string",
                enum: ["statement", "receipt", "invoice", "csv", "other"],
              },
              truncated: { type: "boolean" },
            },
            required: ["facts", "document_kind", "truncated"],
          },
        },
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Extract failed (${response.status}): ${body.slice(0, 240)}`);
  }

  const payload: unknown = await response.json();
  const content =
    payload &&
    typeof payload === "object" &&
    "choices" in payload &&
    Array.isArray((payload as { choices?: { message?: { content?: string } }[] }).choices)
      ? (payload as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
          ?.content
      : undefined;
  if (!content) throw new Error("Extract returned no JSON.");
  return {
    result: extractResultSchema.parse(JSON.parse(content)),
    usage: tokenUsageFromPayload(payload),
  };
}

export async function extractFactsFromText(text: string): Promise<ExtractCall> {
  return completeJson([
    { role: "system", content: EXTRACT_PROMPT },
    { role: "user", content: text.slice(0, 24_000) },
  ]);
}

export async function extractFactsFromImage(
  mime: "image/jpeg" | "image/png",
  bytes: Uint8Array,
): Promise<ExtractCall> {
  const b64 = Buffer.from(bytes).toString("base64");
  return completeJson([
    { role: "system", content: EXTRACT_PROMPT },
    {
      role: "user",
      content: [
        { type: "text", text: "Extract line items from this receipt or statement image." },
        { type: "image_url", image_url: { url: `data:${mime};base64,${b64}` } },
      ],
    },
  ]);
}
