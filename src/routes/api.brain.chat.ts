import { createFileRoute } from "@tanstack/react-router";
import { xai } from "@ai-sdk/xai";
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  type UIMessage,
} from "ai";
import { requireBrainContext } from "@/brain/access.server";
import { assertBrainOrigin, brainCorsHeaders, brainErrorResponse } from "@/brain/http";
import {
  findAssistantAfter,
  loadRawThreadMessages,
  loadThreadUiMessages,
  persistAssistantTurn,
  persistUserMessage,
} from "@/brain/messages.server";
import { buildSystemPrompt } from "@/brain/prompt.server";
import { assertRateLimit } from "@/brain/rate-limit.server";
import { chatBodySchema } from "@/brain/schema";
import { assertThread } from "@/brain/threads.server";
import { buildJarTools } from "@/brain/tools.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// Locked 2026-09-09 against ai@7.0.97 and @ai-sdk/xai@4.0.57:
// streamText, tool, stepCountIs (alias of isStepCount), convertToModelMessages,
// consumeStream, createUIMessageStreamResponse, result.toUIMessageStreamResponse,
// xai.responses('grok-4.6'). consumeSseStream receives { stream }.

const MODEL = process.env["XAI_MODEL"] ?? "grok-4.6";
const WATCHDOG_MS = 90_000;

function replayAssistant(origin: string, message: UIMessage): Response {
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      writer.write({ type: "start", messageId: message.id });
      let i = 0;
      for (const part of message.parts) {
        if (part.type === "text") {
          const id = `t${i}`;
          i += 1;
          writer.write({ type: "text-start", id });
          writer.write({ type: "text-delta", id, delta: part.text });
          writer.write({ type: "text-end", id });
        }
      }
      writer.write({ type: "finish" });
    },
  });
  const response = createUIMessageStreamResponse({ stream });
  const headers = new Headers(response.headers);
  const cors = brainCorsHeaders(origin);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
}

async function writeUsageLog(
  ctx: { brain: { id: string }; userId: string },
  usage: {
    inputTokens?: number | undefined;
    outputTokens?: number | undefined;
    reasoningTokens?: number | undefined;
    cachedInputTokens?: number | undefined;
  },
  steps: unknown[] | undefined,
): Promise<void> {
  await supabaseAdmin.from("brain_usage_events").insert({
    brain_id: ctx.brain.id,
    user_id: ctx.userId,
    kind: "chat",
    model: MODEL,
    prompt_tokens: usage.inputTokens ?? null,
    completion_tokens: usage.outputTokens ?? null,
    reasoning_tokens: usage.reasoningTokens ?? null,
    cached_tokens: usage.cachedInputTokens ?? null,
    tool_steps: steps?.length ?? null,
  });
}

export const Route = createFileRoute("/api/brain/chat")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        try {
          const origin = assertBrainOrigin(request);
          return new Response(null, { status: 204, headers: brainCorsHeaders(origin) });
        } catch (err) {
          return brainErrorResponse("", err);
        }
      },
      POST: async ({ request }) => {
        let origin = "";
        try {
          origin = assertBrainOrigin(request);
          const body = chatBodySchema.parse(await request.json());
          const ctx = await requireBrainContext(body.token, body.potId, request);
          await assertRateLimit(ctx, "chat");
          await assertThread(ctx, body.threadId);

          await persistUserMessage({
            threadId: body.threadId,
            userId: ctx.userId,
            clientMessageId: body.client_message_id,
            text: body.text.trim(),
          });

          const raw = await loadRawThreadMessages(body.threadId);
          const existing = findAssistantAfter(raw, body.client_message_id);
          if (existing) return replayAssistant(origin, existing);

          const history = await loadThreadUiMessages(body.threadId, 40);
          const watchdog = AbortSignal.timeout(WATCHDOG_MS);
          const signal = AbortSignal.any([request.signal, watchdog]);

          const result = streamText({
            model: xai.responses(MODEL),
            providerOptions: { xai: { reasoningEffort: "low" } },
            system: await buildSystemPrompt(ctx),
            messages: await convertToModelMessages(history),
            tools: buildJarTools(ctx),
            stopWhen: stepCountIs(8),
            abortSignal: signal,
            onFinish: async ({ totalUsage, steps }) => {
              await writeUsageLog(ctx, totalUsage, steps);
            },
          });

          const response = result.toUIMessageStreamResponse({
            originalMessages: history,
            consumeSseStream: ({ stream }) => consumeStream({ stream }),
            onFinish: async ({ responseMessage, isAborted }) => {
              if (isAborted) {
                await persistAssistantTurn(body.threadId, {
                  id: responseMessage.id,
                  role: "assistant",
                  parts: [{ type: "text", text: "Interrupted." }],
                });
                return;
              }
              await persistAssistantTurn(body.threadId, responseMessage);
            },
          });

          const headers = new Headers(response.headers);
          for (const [k, v] of Object.entries(brainCorsHeaders(origin))) headers.set(k, v);
          return new Response(response.body, { status: response.status, headers });
        } catch (err) {
          return brainErrorResponse(origin, err);
        }
      },
    },
  },
});
