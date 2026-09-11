import { describe, expect, it } from "vitest";
import { brainVoice } from "./prompt";

describe("brainVoice", () => {
  it("sounds like the glass, not a helpdesk", () => {
    const text = brainVoice("$").join("\n");
    expect(text).toContain("Sam took $45 Friday");
    expect(text).toContain("Next out Friday · Sam");
    expect(text).toContain("$82 left this month");
    expect(text).not.toMatch(/\u2014|\u2013| - /);
  });
});
