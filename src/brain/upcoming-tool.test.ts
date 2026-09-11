import { describe, expect, it } from "vitest";
import { toUpcomingToolItem } from "./upcoming-tool";
import type { UpcomingItem } from "@/lib/jar-types";

const base = {
  potId: "pot-1",
  direction: "out" as const,
  amount: 1243,
  personId: "p1",
  note: "Intuit",
  date: "2026-09-28",
  paused: false,
  isTransfer: false,
};

describe("toUpcomingToolItem", () => {
  it("omits entryId and jarName on a repeat in the open jar", () => {
    const item: UpcomingItem = {
      ...base,
      key: "rule:r1",
      kind: "recurring",
      entryId: null,
      ruleId: "r1",
      jarName: null,
      frequency: "monthly",
    };
    const out = toUpcomingToolItem(item);
    expect(out).not.toHaveProperty("entryId");
    expect(out).not.toHaveProperty("jarName");
    expect(out).toMatchObject({ kind: "recurring", ruleId: "r1" });
  });

  it("keeps entryId on a future-dated row, and jarName only for a sub-jar", () => {
    const item: UpcomingItem = {
      ...base,
      key: "entry:e1",
      kind: "entry",
      entryId: "e1",
      ruleId: null,
      jarName: "Eating out",
      frequency: null,
    };
    const out = toUpcomingToolItem(item);
    expect(out).toMatchObject({ kind: "entry", entryId: "e1", jarName: "Eating out" });
    expect(out).not.toHaveProperty("ruleId");
    expect(out).not.toHaveProperty("frequency");
  });
});
