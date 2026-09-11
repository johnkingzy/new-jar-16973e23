import { describe, expect, it } from "vitest";
import { looksOffTopic } from "./scope";

describe("looksOffTopic", () => {
  it("lets jar questions through", () => {
    expect(looksOffTopic("What's in the jar?")).toBe(false);
    expect(looksOffTopic("What did we spend last week?")).toBe(false);
    expect(looksOffTopic("Make the Intuit repeat 12.43")).toBe(false);
  });

  it("refuses programming and trivia", () => {
    expect(looksOffTopic("Give me a python code for fizzbuzz")).toBe(true);
    expect(looksOffTopic("is today 25 years since 9/11")).toBe(true);
    expect(looksOffTopic("write a function in python that sorts a list")).toBe(true);
  });
});
