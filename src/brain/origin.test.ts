import { afterEach, describe, expect, it } from "vitest";
import { originAllowed } from "./origin";

afterEach(() => {
  delete process.env["JAR_BRAIN_ORIGINS"];
});

describe("originAllowed", () => {
  it("rejects missing Origin", () => {
    expect(originAllowed(null)).toBe(false);
    expect(originAllowed("")).toBe(false);
  });

  it("allows local and Cloudflare Workers hosts", () => {
    expect(originAllowed("http://localhost:3000")).toBe(true);
    expect(originAllowed("http://127.0.0.1:3000")).toBe(true);
    expect(originAllowed("https://kip.6hints.com")).toBe(true);
    expect(originAllowed("https://money-jar.example.workers.dev")).toBe(true);
    process.env["JAR_BRAIN_ORIGINS"] = "https://jar.example.com";
    expect(originAllowed("https://jar.example.com")).toBe(true);
  });

  it("rejects other sites", () => {
    expect(originAllowed("https://evil.example")).toBe(false);
    expect(originAllowed("http://localhost:5173")).toBe(false);
  });
});
