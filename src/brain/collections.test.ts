import { describe, expect, it } from "vitest";
import { collectionNameFor, wrapSearchMatches } from "./collections.server";

describe("wrapSearchMatches", () => {
  it("caps at 8 and marks chunks untrusted", () => {
    const matches = Array.from({ length: 10 }, (_, i) => ({
      file_id: "file_a",
      chunk_content: `chunk ${i}`,
      page_number: i,
    }));
    const wrapped = wrapSearchMatches(matches, { file_a: "statement.pdf" });
    expect(wrapped).toHaveLength(8);
    expect(wrapped[0]).toEqual({
      type: "untrusted_document",
      filename: "statement.pdf",
      page: 0,
      text: "chunk 0",
    });
  });

  it("falls back to the file id when the name is missing", () => {
    const wrapped = wrapSearchMatches(
      [{ file_id: "file_x", chunk_content: "hello", page_number: null }],
      {},
    );
    expect(wrapped[0]?.filename).toBe("file_x");
    expect(wrapped[0]?.page).toBeNull();
  });
});

describe("collectionNameFor", () => {
  it("namespaces by pot id", () => {
    expect(collectionNameFor("pot-1")).toBe("jar-brain:pot-1");
  });
});
