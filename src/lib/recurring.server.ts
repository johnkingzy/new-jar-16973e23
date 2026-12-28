import { getDb } from "./cf-env.server";
import { mapRecurring, placeholders, type RawRow } from "@/db/mappers";
import { buildAuditStatement } from "./audit.server";
import { todayISO } from "./jar-format";
import { toRecurringRule } from "./pot-types";
import { advanceDate } from "./recurrence";

/** How many missed occurrences one read is willing to catch up on. */
const MAX_CATCH_UP = 120;

export async function applyDueRecurring(
  rootPotId: string,
  potIds: string[],
  timeZone = "UTC",
): Promise<void> {
  if (potIds.length === 0) return;
  const db = await getDb();
  const today = todayISO(timeZone);

  let dueRows: RawRow[] = [];
  try {
    const res = await db
      .prepare(
        `SELECT * FROM recurring_entries
         WHERE pot_id IN (${placeholders(potIds.length)})
           AND deleted_at IS NULL
           AND paused = 0
           AND next_date <= ?`,
      )
      .bind(...potIds, today)
      .all<RawRow>();
    dueRows = res.results ?? [];
  } catch (err) {
    console.error("[applyDueRecurring] lookup failed", err);
    return;
  }

  for (const raw of dueRows) {
    const rule = toRecurringRule(mapRecurring(raw));
    let cursor = rule.next_date;

    for (let step = 0; step < MAX_CATCH_UP; step += 1) {
      if (cursor > today) break;
      if (rule.end_date && cursor > rule.end_date) break;

      const following = advanceDate(cursor, rule.frequency);
      const claimed = await db
        .prepare(
          `UPDATE recurring_entries SET next_date = ?
           WHERE id = ? AND next_date = ? AND deleted_at IS NULL
           RETURNING id`,
        )
        .bind(following, rule.id, cursor)
        .first<{ id: string }>();

      if (!claimed) break;

      const entryId = crypto.randomUUID();
      try {
        await db.batch([
          db
            .prepare(
              `INSERT INTO entries (id, pot_id, direction, amount, person_id, entry_date, note, recurring_entry_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              entryId,
              rule.pot_id,
              rule.direction,
              rule.amount,
              rule.person_id,
              cursor,
              rule.note,
              rule.id,
            ),
          buildAuditStatement(db, {
            rootPotId,
            actor: "system:recurring",
            source: "system",
            action: "create",
            entity: "entry",
            entityId: entryId,
            after: {
              pot_id: rule.pot_id,
              direction: rule.direction,
              amount: rule.amount,
              person_id: rule.person_id,
              entry_date: cursor,
              note: rule.note,
              recurring_entry_id: rule.id,
            },
          }),
        ]);
      } catch (err) {
        await db
          .prepare(`UPDATE recurring_entries SET next_date = ? WHERE id = ? AND next_date = ?`)
          .bind(cursor, rule.id, following)
          .run();
        console.error("[applyDueRecurring] booking failed", err);
        break;
      }

      cursor = following;
    }
  }
}
