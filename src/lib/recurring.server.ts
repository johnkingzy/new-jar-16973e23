import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { todayISO } from "./jar-format";
import { toRecurringRule } from "./pot-types";
import { advanceDate } from "./recurrence";

/** How many missed occurrences one read is willing to catch up on. */
const MAX_CATCH_UP = 120;
/**
 * Books every recurring entry that has come due, then moves its rule on to the
 * next date. Called on read, which is what makes "applied on the day itself"
 * true without a scheduler: whoever opens the jar first that day writes the
 * entry, and until then the occurrence shows as upcoming.
 *
 * Each occurrence is claimed with a compare-and-swap on `next_date`, so two
 * simultaneous reads can't book the same payment twice.
 */
export async function applyDueRecurring(potIds: string[]): Promise<void> {
  if (potIds.length === 0) return;
  const supabase = supabaseAdmin;
  const today = todayISO();

  const { data: due, error } = await supabase
    .from("recurring_entries")
    .select("*")
    .in("pot_id", potIds)
    .eq("paused", false)
    .lte("next_date", today);

  // A jar that can't book its repeats is still worth showing, so log and move on
  // rather than failing the whole read.
  if (error) {
    console.error("[applyDueRecurring] lookup failed", error.message);
    return;
  }

  for (const row of due ?? []) {
    const rule = toRecurringRule(row);
    let cursor = rule.next_date;

    for (let step = 0; step < MAX_CATCH_UP; step += 1) {
      if (cursor > today) break;
      if (rule.end_date && cursor > rule.end_date) break;

      const following = advanceDate(cursor, rule.frequency);
      const { data: claimed } = await supabase
        .from("recurring_entries")
        .update({ next_date: following })
        .eq("id", rule.id)
        .eq("next_date", cursor)
        .select("id")
        .maybeSingle();

      // Somebody else claimed this occurrence, or the rule changed underneath us.
      if (!claimed) break;

      const { error: insertError } = await supabase.from("entries").insert({
        pot_id: rule.pot_id,
        direction: rule.direction,
        amount: rule.amount,
        person_id: rule.person_id,
        entry_date: cursor,
        note: rule.note,
        recurring_entry_id: rule.id,
      });

      if (insertError) {
        // Hand the occurrence back so it isn't silently skipped. The next read
        // retries it.
        await supabase
          .from("recurring_entries")
          .update({ next_date: cursor })
          .eq("id", rule.id)
          .eq("next_date", following);
        console.error("[applyDueRecurring] booking failed", insertError.message);
        break;
      }

      cursor = following;
    }
  }
}
