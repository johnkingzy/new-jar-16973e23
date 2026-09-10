import { describe, expect, it } from "vitest";
import { pickIngestJob, type JobRow } from "./ingest.server";

function job(partial: Partial<JobRow> & Pick<JobRow, "id" | "step">): JobRow {
  return {
    source_id: "src",
    status: "queued",
    attempts: 0,
    updated_at: "2026-09-10T00:00:00.000Z",
    ...partial,
  };
}

describe("pickIngestJob", () => {
  it("prefers index over extract so scans get chunks first", () => {
    const picked = pickIngestJob([
      job({ id: "extract-1", step: "extract" }),
      job({ id: "index-1", step: "index" }),
    ]);
    expect(picked?.id).toBe("index-1");
  });

  it("skips a fresh running job and takes the queued one", () => {
    const now = Date.parse("2026-09-10T00:01:00.000Z");
    const picked = pickIngestJob(
      [
        job({
          id: "running",
          step: "extract",
          status: "running",
          updated_at: "2026-09-10T00:00:50.000Z",
        }),
        job({ id: "queued", step: "extract" }),
      ],
      now,
    );
    expect(picked?.id).toBe("queued");
  });

  it("steals a running job after five minutes", () => {
    const now = Date.parse("2026-09-10T00:06:00.000Z");
    const picked = pickIngestJob(
      [
        job({
          id: "stale",
          step: "index",
          status: "running",
          updated_at: "2026-09-10T00:00:00.000Z",
        }),
      ],
      now,
    );
    expect(picked?.id).toBe("stale");
  });
});
