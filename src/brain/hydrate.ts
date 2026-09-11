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
