import { describe, expect, it } from "vitest";
import { everyFactHasPerson } from "./proposal";

describe("everyFactHasPerson", () => {
  it("is ready when each row already has a person", () => {
    expect(
      everyFactHasPerson(
        [
          { id: "a", person_id: "p1" },
          { id: "b", person_id: "p2" },
        ],
        {},
      ),
    ).toBe(true);
  });

  it("accepts an overlay person when the row does not have one", () => {
    expect(everyFactHasPerson([{ id: "a", person_id: null }], { a: { personId: "p1" } })).toBe(
      true,
    );
  });

  it("blocks confirm until every selected row has a person", () => {
    expect(
      everyFactHasPerson(
        [
          { id: "a", person_id: "p1" },
          { id: "b", person_id: null },
        ],
        { a: { personId: "p1" } },
      ),
    ).toBe(false);
  });
});
