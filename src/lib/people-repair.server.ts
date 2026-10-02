/**
 * People tagged on a tree but living on a jar outside it. Link and unlink are
 * what create that situation, so they call this before the tree change is
 * committed. A failed repair leaves the tree as it was and can be retried.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { mergePeople, type Person } from "./pot-types";

export async function adoptOutsidePeople(homePotId: string, treeIds: string[]): Promise<void> {
  if (treeIds.length === 0) return;

  const [{ data: peopleRows }, { data: entryRows }, { data: recurringRows }] = await Promise.all([
    supabaseAdmin.from("people").select("*").in("pot_id", treeIds),
    supabaseAdmin
      .from("entries")
      .select("people(*)")
      .in("pot_id", treeIds)
      .not("person_id", "is", null),
    supabaseAdmin
      .from("recurring_entries")
      .select("people(*)")
      .in("pot_id", treeIds)
      .not("person_id", "is", null),
  ]);

  const people = mergePeople((peopleRows ?? []) as Person[], [
    ...(entryRows ?? []).map((row) => (row as { people?: unknown }).people),
    ...(recurringRows ?? []).map((row) => (row as { people?: unknown }).people),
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

    const [
      { count: origEntries, error: entryCountError },
      { count: origRecurring, error: ruleCountError },
    ] = await Promise.all([
      supabaseAdmin
        .from("entries")
        .select("id", { count: "exact", head: true })
        .eq("pot_id", person.pot_id)
        .eq("person_id", person.id),
      supabaseAdmin
        .from("recurring_entries")
        .select("id", { count: "exact", head: true })
        .eq("pot_id", person.pot_id)
        .eq("person_id", person.id),
    ]);
    if (entryCountError || ruleCountError) {
      throw new Error("Couldn't check where this person is used.");
    }

    const usedInOriginal = (origEntries ?? 0) > 0 || (origRecurring ?? 0) > 0;
    if (usedInOriginal) {
      const { data: cloned, error: cloneError } = await supabaseAdmin
        .from("people")
        .insert({
          pot_id: homePotId,
          name: person.name,
          note: person.note,
          archived: person.archived,
        })
        .select()
        .single();
      if (cloneError || !cloned) throw new Error("Couldn't keep this person on the jar.");

      const [{ error: entryError }, { error: ruleError }] = await Promise.all([
        supabaseAdmin
          .from("entries")
          .update({ person_id: cloned.id })
          .in("pot_id", treeIds)
          .eq("person_id", person.id),
        supabaseAdmin
          .from("recurring_entries")
          .update({ person_id: cloned.id })
          .in("pot_id", treeIds)
          .eq("person_id", person.id),
      ]);
      if (entryError || ruleError) throw new Error("Couldn't keep this person on the jar.");
    } else {
      const { error } = await supabaseAdmin
        .from("people")
        .update({ pot_id: homePotId })
        .eq("id", person.id);
      if (error) throw new Error("Couldn't keep this person on the jar.");
    }
    existingNames.add(person.name.toLowerCase());
  }
}
