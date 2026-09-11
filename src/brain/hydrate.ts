export type HydrateDecision = "hydrate" | "skip" | "catch-up";

/**
 * When to copy DB history into the live chat.
 * Never compare message counts across threads: useChat can still hold the old
 * thread's messages for a tick after the id changes, and that used to skip hydrate.
 */
export function decideHydrate(input: {
  threadId: string;
  hydratedThread: string | null;
  streaming: boolean;
  localCount: number;
  dbCount: number;
}): HydrateDecision {
  if (input.streaming) return "skip";
  if (input.hydratedThread !== input.threadId) return "hydrate";
  if (input.dbCount > input.localCount) return "catch-up";
  return "skip";
}

export function assistantClientMessageId(messageId: string): string {
  return `a:${messageId}`;
}

export type AssistantPersistPlan =
  { action: "insert"; clientMessageId: string } | { action: "update"; clientMessageId: string };

/**
 * useChat can reuse the same assistant id on later turns. The unique
 * (thread_id, client_message_id) row must not be overwritten: that left the
 * new reply sitting on the old timestamp, so history showed the answer before
 * the question.
 */
export function planAssistantPersist(input: {
  messageId: string;
  conflict: boolean;
  last: { role: string; clientMessageId: string | null } | null;
  uniqueSuffix: string;
}): AssistantPersistPlan {
  const base = assistantClientMessageId(input.messageId);
  if (!input.conflict) return { action: "insert", clientMessageId: base };
  const lastId = input.last?.clientMessageId;
  if (
    input.last?.role === "assistant" &&
    lastId &&
    (lastId === base || lastId.startsWith(`${base}:`))
  ) {
    return { action: "update", clientMessageId: lastId };
  }
  return { action: "insert", clientMessageId: `${base}:${input.uniqueSuffix}` };
}
