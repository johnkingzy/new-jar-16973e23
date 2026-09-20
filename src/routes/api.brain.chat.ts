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
  deleteInterruptedAssistantTurn,
  findAssistantAfter,
  isInterruptedTurn,
  loadRawThreadMessages,
  loadThreadUiMessages,
  persistAssistantTurn,
  persistUserMessage,
} from "@/brain/messages.server";
import { buildSystemPrompt } from "@/brain/prompt.server";
import { assertRateLimit } from "@/brain/rate-limit.server";
import { chatBodySchema } from "@/brain/schema";
import { assertThread } from "@/brain/threads.server";
import { looksOffTopic, OFF_TOPIC_REPLY } from "@/brain/scope";
import { maybeTitleThread } from "@/brain/titles.server";
import { buildJarTools } from "@/brain/tools.server";
import { logBrainFailure, recordUsage, toolNamesFromSteps } from "@/brain/usage.server";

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
        let ctx: Awaited<ReturnType<typeof requireBrainContext>> | undefined;
        try {
          origin = assertBrainOrigin(request);
          const body = chatBodySchema.parse(await request.json());
          ctx = await requireBrainContext(body.token, body.potId, request);
          const session = ctx;
          await assertRateLimit(session, "chat");
          const started = Date.now();
          await assertThread(session, body.threadId);

          await persistUserMessage({
            threadId: body.threadId,
            userId: session.userId,
            clientMessageId: body.client_message_id,
            text: body.text.trim(),
          });

          if (looksOffTopic(body.text)) {
            const refusal: UIMessage = {
              id: crypto.randomUUID(),
              role: "assistant",
              parts: [{ type: "text", text: OFF_TOPIC_REPLY }],
            };
            await persistAssistantTurn(body.threadId, refusal);
            return replayAssistant(origin, refusal);
          }

          const raw = await loadRawThreadMessages(body.threadId);
          const existing = findAssistantAfter(raw, body.client_message_id);
          if (existing) {
            if (isInterruptedTurn(existing)) {
              await deleteInterruptedAssistantTurn(body.threadId, body.client_message_id);
            } else {
              return replayAssistant(origin, existing);
            }
          }

          const history = await loadThreadUiMessages(body.threadId, 40);
          const watchdog = AbortSignal.timeout(WATCHDOG_MS);
          const signal = AbortSignal.any([request.signal, watchdog]);

          const result = streamText({
            model: xai.responses(MODEL),
            providerOptions: { xai: { reasoningEffort: "low" } },
            system: await buildSystemPrompt(session),
            messages: await convertToModelMessages(history),
            tools: buildJarTools(session),
            stopWhen: stepCountIs(8),
            abortSignal: signal,
            onFinish: async ({ totalUsage, steps }) => {
              const tools = toolNamesFromSteps(steps);
              const extra = totalUsage as typeof totalUsage & {
                reasoningTokens?: number;
                cachedInputTokens?: number;
              };
              await recordUsage({
                brainId: session.brain.id,
                userId: session.userId,
                potId: session.scope.id,
                kind: "chat",
                model: MODEL,
                usage: {
                  ...(extra.inputTokens != null ? { promptTokens: extra.inputTokens } : {}),
                  ...(extra.outputTokens != null ? { completionTokens: extra.outputTokens } : {}),
                  ...(extra.reasoningTokens != null
                    ? { reasoningTokens: extra.reasoningTokens }
                    : {}),
                  ...(extra.cachedInputTokens != null
                    ? { cachedTokens: extra.cachedInputTokens }
                    : {}),
                },
                toolSteps: steps?.length,
                tools,
                ms: Date.now() - started,
                evt: "brain.chat.finish",
              });
            },
          });

          const response = result.toUIMessageStreamResponse({
            originalMessages: history,
            consumeSseStream: ({ stream }) => consumeStream({ stream }),
            onFinish: async ({ responseMessage, isAborted }) => {
              try {
                if (isAborted) {
                  await persistAssistantTurn(body.threadId, {
                    id: responseMessage.id,
                    role: "assistant",
                    parts: [{ type: "text", text: "Interrupted." }],
                  });
                  return;
                }
                await persistAssistantTurn(body.threadId, responseMessage);
                const assistantText = responseMessage.parts
                  .filter((part) => part.type === "text")
                  .map((part) => (part.type === "text" ? part.text : ""))
                  .join("\n")
                  .trim();
                void maybeTitleThread(body.threadId, body.text.trim(), assistantText).catch(
                  () => undefined,
                );
              } catch (err) {
                logBrainFailure(err, session);
              }
            },
          });

          const headers = new Headers(response.headers);
          for (const [k, v] of Object.entries(brainCorsHeaders(origin))) headers.set(k, v);
          return new Response(response.body, { status: response.status, headers });
        } catch (err) {
          logBrainFailure(err, ctx);
          return brainErrorResponse(origin, err);
        }
      },
    },
  },
});
