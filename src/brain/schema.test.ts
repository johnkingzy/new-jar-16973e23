import { describe, expect, it } from "vitest";
import { assistantClientMessageId, planAssistantPersist } from "./hydrate";
import { brainMessageId, setFeedbackInput } from "./schema";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

function feedback(messageId: string) {
  return setFeedbackInput.safeParse({
    token: "share-token",
    threadId: UUID,
    messageId,
    vote: "helpful",
  });
}

describe("brainMessageId", () => {
  it("accepts a live uuid and hydrated assistant persist ids", () => {
    expect(brainMessageId.safeParse(UUID).success).toBe(true);
    expect(brainMessageId.safeParse(assistantClientMessageId(UUID)).success).toBe(true);

    const reused = planAssistantPersist({
      messageId: UUID,
      conflict: true,
      last: { role: "user", clientMessageId: "user-1" },
      uniqueSuffix: UUID,
    });
    expect(reused).toEqual({ action: "insert", clientMessageId: `a:${UUID}:${UUID}` });
    expect(brainMessageId.safeParse(reused.clientMessageId).success).toBe(true);
  });

  it("lets thumbs-up through after hydrate (colon used to fail /^[\\w-]+$/)", () => {
    const result = feedback(assistantClientMessageId(UUID));
    expect(result.success).toBe(true);
  });

  it("still rejects junk", () => {
    expect(feedback("a:../secret").success).toBe(false);
    expect(feedback("has space").success).toBe(false);
    expect(feedback("").success).toBe(false);
  });
});
