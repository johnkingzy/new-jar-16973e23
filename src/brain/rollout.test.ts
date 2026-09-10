import { afterEach, describe, expect, it } from "vitest";
import { brainEnabledFor, potRolloutBucket } from "./rollout";

const pot = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

afterEach(() => {
  delete process.env["JAR_BRAIN_ENABLED"];
  delete process.env["JAR_BRAIN_POT_ALLOWLIST"];
  delete process.env["JAR_BRAIN_ROLLOUT_PCT"];
});

describe("brainEnabledFor", () => {
  it("is off unless JAR_BRAIN_ENABLED is true", () => {
    expect(brainEnabledFor(pot)).toBe(false);
    process.env["JAR_BRAIN_ENABLED"] = "true";
    process.env["JAR_BRAIN_ROLLOUT_PCT"] = "0";
    expect(brainEnabledFor(pot)).toBe(false);
  });

  it("honours the allowlist even at 0%", () => {
    process.env["JAR_BRAIN_ENABLED"] = "true";
    process.env["JAR_BRAIN_ROLLOUT_PCT"] = "0";
    process.env["JAR_BRAIN_POT_ALLOWLIST"] = pot;
    expect(brainEnabledFor(pot)).toBe(true);
    expect(brainEnabledFor("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")).toBe(false);
  });

  it("rolls out by bucket when percent is 100", () => {
    process.env["JAR_BRAIN_ENABLED"] = "true";
    process.env["JAR_BRAIN_ROLLOUT_PCT"] = "100";
    expect(brainEnabledFor(pot)).toBe(true);
    expect(potRolloutBucket(pot)).toBeGreaterThanOrEqual(0);
    expect(potRolloutBucket(pot)).toBeLessThan(100);
  });

  it("defaults to 10% when the percent env is missing", () => {
    process.env["JAR_BRAIN_ENABLED"] = "true";
    const inTen = "00000000-0000-0000-0000-000000000000";
    expect(potRolloutBucket(inTen)).toBeLessThan(10);
    expect(brainEnabledFor(inTen)).toBe(true);
    expect(potRolloutBucket(pot)).toBeGreaterThanOrEqual(10);
    expect(brainEnabledFor(pot)).toBe(false);
  });
});
