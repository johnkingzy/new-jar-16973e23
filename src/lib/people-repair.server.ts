/**
 * People tagged on a tree but living on a jar outside it. Link and unlink are
 * what create that situation, so they call this before the tree change is
 * committed. A failed repair leaves the tree as it was and can be retried.
 */
import { getDb } from "./cf-env.server";
import { fromBool, mapPerson, placeholders, type RawRow } from "@/db/mappers";
import { mergePeople, type Person } from "./pot-types";

export async function adoptOutsidePeople(homePotId: string, treeIds: string[]): Promise<void> {
  if (treeIds.length === 0) return;
  const db = await getDb();
  const ph = placeholders(treeIds.length);

  const [peopleRes, entryRes, recurringRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM people WHERE pot_id IN (${ph}) AND deleted_at IS NULL`)
      .bind(...treeIds)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT DISTINCT p.* FROM entries e
         JOIN people p ON p.id = e.person_id
         WHERE e.pot_id IN (${ph})
           AND e.deleted_at IS NULL
           AND e.person_id IS NOT NULL
           AND p.deleted_at IS NULL`,
      )
      .bind(...treeIds)
      .all<RawRow>(),
    db
      .prepare(
        `SELECT DISTINCT p.* FROM recurring_entries r
         JOIN people p ON p.id = r.person_id
         WHERE r.pot_id IN (${ph})
           AND r.deleted_at IS NULL
           AND r.person_id IS NOT NULL
           AND p.deleted_at IS NULL`,
      )
      .bind(...treeIds)
      .all<RawRow>(),
  ]);

  const people = mergePeople((peopleRes.results ?? []).map(mapPerson) as Person[], [
    ...(entryRes.results ?? []).map(mapPerson),
    ...(recurringRes.results ?? []).map(mapPerson),
  ]);
  const unparented = people.filter((person) => !treeIds.includes(person.pot_id));
  if (unparented.length === 0) return;

  const existingNames = new Set(
    people
      .filter((person) => treeIds.includes(person.pot_id))
      .map((person) => person.name.toLowerCase()),
  );

  for (const person of unparented) {
    if (existingNames.has(person.name.toLowerCase())) continue;

    const [origEntriesRow, origRecurringRow] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM entries
           WHERE pot_id = ? AND person_id = ? AND deleted_at IS NULL`,
        )
        .bind(person.pot_id, person.id)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM recurring_entries
           WHERE pot_id = ? AND person_id = ? AND deleted_at IS NULL`,
        )
        .bind(person.pot_id, person.id)
        .first<{ cnt: number }>(),
    ]);

    const usedInOriginal = (origEntriesRow?.cnt ?? 0) > 0 || (origRecurringRow?.cnt ?? 0) > 0;
    if (usedInOriginal) {
      const clonedId = crypto.randomUUID();
      await db
        .prepare(`INSERT INTO people (id, pot_id, name, note, archived) VALUES (?, ?, ?, ?, ?)`)
        .bind(clonedId, homePotId, person.name, person.note, fromBool(person.archived))
        .run();

      await Promise.all([
        db
          .prepare(`UPDATE entries SET person_id = ? WHERE pot_id IN (${ph}) AND person_id = ?`)
          .bind(clonedId, ...treeIds, person.id)
          .run(),
        db
          .prepare(`UPDATE recurring_entries SET person_id = ? WHERE pot_id IN (${ph}) AND person_id = ?`)
          .bind(clonedId, ...treeIds, person.id)
          .run(),
      ]);
    } else {
      await db.prepare(`UPDATE people SET pot_id = ? WHERE id = ?`).bind(homePotId, person.id).run();
    }
    existingNames.add(person.name.toLowerCase());
  }
}
