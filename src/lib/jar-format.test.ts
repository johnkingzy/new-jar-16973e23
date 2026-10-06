import { describe, expect, it } from "vitest";
import { glassFill, heldShare } from "./jar-format";

describe("heldShare", () => {
  it("returns null when nothing has come in", () => {
    expect(heldShare(0, 0)).toBeNull();
  });

  it("is the share of inflow still in the jar", () => {
    expect(heldShare(5_500, 10_000)).toBeCloseTo(55);
    expect(heldShare(-200, 10_000)).toBe(0);
    expect(heldShare(12_000, 10_000)).toBe(100);
  });
});

describe("glassFill", () => {
  it("stays near empty when the jar is overdrawn", () => {
    expect(glassFill(-500, 10_000)).toBe(6);
  });

  it("uses a target when one is set, otherwise the inflow", () => {
    expect(glassFill(2_500, 10_000, 5_000)).toBe(50);
    expect(glassFill(5_500, 10_000)).toBeCloseTo(55);
  });

  it("keeps a sliver when a little money remains", () => {
    expect(glassFill(100, 10_000)).toBe(8);
  });

  it("does not pretend a lone balance has a scale", () => {
    expect(glassFill(4_000, 0)).toBe(36);
  });
});
