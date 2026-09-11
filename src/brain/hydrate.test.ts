import { describe, expect, it } from "vitest";
import { assistantClientMessageId, decideHydrate } from "./hydrate";

describe("decideHydrate", () => {
  it("hydrates when opening a different thread, even if local messages outnumber DB", () => {
    expect(
      decideHydrate({
        threadId: "b",
        hydratedThread: "a",
        streaming: false,
        localCount: 6,
        dbCount: 2,
      }),
    ).toBe("hydrate");
  });

  it("does not clobber a live stream", () => {
    expect(
      decideHydrate({
        threadId: "a",
        hydratedThread: null,
        streaming: true,
        localCount: 0,
        dbCount: 4,
      }),
    ).toBe("skip");
  });

  it("catches up when DB persisted a turn the live list is missing", () => {
    expect(
      decideHydrate({
        threadId: "a",
        hydratedThread: "a",
        streaming: false,
        localCount: 2,
        dbCount: 3,
      }),
    ).toBe("catch-up");
  });
});

describe("assistantClientMessageId", () => {
  it("prefixes so it cannot collide with the user turn id", () => {
    expect(assistantClientMessageId("msg-1")).toBe("a:msg-1");
  });
});
