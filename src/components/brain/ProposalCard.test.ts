import { describe, expect, it } from "vitest";
import { everyFactHasPerson, formatChangeLines } from "./proposal";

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

describe("formatChangeLines", () => {
  it("describes replacing a booked row", () => {
    const lines = formatChangeLines(
      {
        proposalId: "11111111-1111-4111-8111-111111111111",
        kind: "edit_entry",
        entry_id: "22222222-2222-4222-8222-222222222222",
        pot_id: "33333333-3333-4333-8333-333333333333",
        before: {
          amount: 678,
          entry_date: "2026-08-12",
          direction: "out",
          person_id: "p1",
          note: "Intuit",
        },
        after: {
          amount: 1243,
          entry_date: "2026-08-12",
          direction: "out",
          person_id: "p1",
          note: "Intuit",
          amount_major: 12.43,
        },
        summary: "Updated.",
      },
      "C$",
      [{ id: "p1", name: "Sam" }],
    );
    expect(lines[0]).toContain("C$6.78");
    expect(lines[0]).toContain("C$12.43");
  });
});
