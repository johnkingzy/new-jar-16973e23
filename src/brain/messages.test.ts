import { describe, expect, it, vi } from "vitest";
import { findAssistantAfter, isInterruptedTurn } from "./messages.server";
import type { UIMessage } from "ai";

describe("messages.server", () => {
  describe("isInterruptedTurn", () => {
    it("returns true when assistant turn has text 'Interrupted.'", () => {
      const msg: UIMessage = {
        id: "msg-1",
        role: "assistant",
        parts: [{ type: "text", text: "Interrupted." }],
      };
      expect(isInterruptedTurn(msg)).toBe(true);
    });

    it("returns false for regular assistant responses", () => {
      const msg: UIMessage = {
        id: "msg-2",
        role: "assistant",
        parts: [{ type: "text", text: "Sam took $45 Friday." }],
      };
      expect(isInterruptedTurn(msg)).toBe(false);
    });

    it("returns false for user messages", () => {
      const msg: UIMessage = {
        id: "msg-3",
        role: "user",
        parts: [{ type: "text", text: "Interrupted." }],
      };
      expect(isInterruptedTurn(msg)).toBe(false);
    });
  });

  describe("findAssistantAfter", () => {
    it("finds the assistant turn following the matching user client message id", () => {
      const rows = [
        {
          id: "1",
          role: "user",
          parts: [{ type: "text", text: "how much is left?" }],
          client_message_id: "client-1",
          created_at: "2026-09-01T10:00:00Z",
        },
        {
          id: "2",
          role: "assistant",
          parts: [{ type: "text", text: "$400 remaining." }],
          client_message_id: "asst-1",
          created_at: "2026-09-01T10:00:05Z",
        },
      ];

      const found = findAssistantAfter(rows, "client-1");
      expect(found).not.toBeNull();
      expect(found?.role).toBe("assistant");
      expect(found?.parts).toEqual([{ type: "text", text: "$400 remaining." }]);
    });

    it("returns null if no assistant message follows", () => {
      const rows = [
        {
          id: "1",
          role: "user",
          parts: [{ type: "text", text: "how much is left?" }],
          client_message_id: "client-1",
          created_at: "2026-09-01T10:00:00Z",
        },
      ];

      const found = findAssistantAfter(rows, "client-1");
      expect(found).toBeNull();
    });
  });
});
