import { describe, expect, it } from "vitest";
import { asPerson, mergePeople, type Person } from "./pots.server";

describe("asPerson", () => {
  it("extracts a valid person object", () => {
    const raw = {
      id: "49b6afad-1111-2222-3333-444444444444",
      pot_id: "pot-123",
      name: "Alex",
      note: "Friend",
      archived: false,
    };
    const person = asPerson(raw);
    expect(person).toEqual({
      id: "49b6afad-1111-2222-3333-444444444444",
      pot_id: "pot-123",
      name: "Alex",
      note: "Friend",
      archived: false,
    });
  });

  it("handles null or non-object values", () => {
    expect(asPerson(null)).toBeNull();
    expect(asPerson(undefined)).toBeNull();
    expect(asPerson("string")).toBeNull();
    expect(asPerson(123)).toBeNull();
  });

  it("handles missing optional note and missing pot_id", () => {
    const raw = {
      id: "49b6afad-1111-2222-3333-444444444444",
      name: "Sam",
    };
    const person = asPerson(raw);
    expect(person).toEqual({
      id: "49b6afad-1111-2222-3333-444444444444",
      pot_id: "",
      name: "Sam",
      note: null,
      archived: false,
    });
  });
});

describe("mergePeople", () => {
  const basePeople: Person[] = [
    {
      id: "person-1",
      pot_id: "pot-a",
      name: "Charlie",
      note: null,
      archived: false,
    },
    {
      id: "person-2",
      pot_id: "pot-a",
      name: "Alice",
      note: null,
      archived: false,
    },
  ];

  it("includes people from base list and sorts by name", () => {
    const merged = mergePeople(basePeople, []);
    expect(merged.map((p) => p.name)).toEqual(["Alice", "Charlie"]);
  });

  it("merges people from entries even if their pot_id is outside the tree", () => {
    const extras = [
      {
        id: "49b6afad-1111-2222-3333-444444444444",
        pot_id: "pot-b-unlinked",
        name: "Bob",
        note: null,
        archived: false,
      },
    ];

    const merged = mergePeople(basePeople, extras);
    expect(merged.map((p) => p.name)).toEqual(["Alice", "Bob", "Charlie"]);
    expect(merged.find((p) => p.id === "49b6afad-1111-2222-3333-444444444444")).toBeDefined();
  });

  it("deduplicates if person already exists in base list", () => {
    const extras = [
      {
        id: "person-1",
        pot_id: "pot-a",
        name: "Charlie",
        note: null,
        archived: false,
      },
    ];

    const merged = mergePeople(basePeople, extras);
    expect(merged).toHaveLength(2);
  });

  it("handles array wrappers in extras (e.g. from Supabase join formats)", () => {
    const extras = [
      [
        {
          id: "person-3",
          pot_id: "pot-other",
          name: "David",
          note: null,
          archived: false,
        },
      ],
    ];

    const merged = mergePeople(basePeople, extras);
    expect(merged.map((p) => p.name)).toEqual(["Alice", "Charlie", "David"]);
  });
});
