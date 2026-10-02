import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { todayISO } from "./jar-format";
import { collectSubtreeIds, computeJarTotals, computePotNodeStats } from "./jar-totals";
import { buildUpcoming, type UpcomingRule } from "./jar-upcoming";
import {
  mergePeople,
  toRecurringRule,
  type Entry,
  type Person,
  type PotNodeStat,
  type ShareLink,
} from "./pot-types";
import { getOptionalUserId } from "./session.server";
import { applyDueRecurring } from "./recurring.server";
import { resolveScope } from "./pot-scope.server";

export async function getPotData(token: string, potId?: string | undefined) {
  const { resolved, scope, tree } = await resolveScope(token, potId);

  const supabase = supabaseAdmin;
  const userId = await getOptionalUserId();
  const treeIds = tree.map((p) => p.id);

  // Before anything is counted: whatever fell due today becomes a real entry.
  await applyDueRecurring(treeIds);

  const [{ data: peopleRows }, { data: allEntries }, { data: links }, { data: recurringRows }] =
    await Promise.all([
      // People live on whichever jar they were added to. A linked-in sub-jar
      // keeps its own list, so we load every person in the tree, not only the
      // token's root. Otherwise opening a sub-jar looks empty until you unlink it.
      supabase.from("people").select("*").in("pot_id", treeIds).order("name"),
      supabase
        .from("entries")
        .select("*, people(*)")
        .in("pot_id", treeIds)
        .order("entry_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("share_links")
        .select("id, pot_id, label, role, allowed_person_ids, revoked")
        .eq("pot_id", resolved.pot.id)
        .eq("revoked", false),
      supabase.from("recurring_entries").select("*, people(*)").in("pot_id", treeIds),
    ]);

  const people = mergePeople((peopleRows ?? []) as Person[], [
    ...(allEntries ?? []).map((row) => (row as { people?: unknown }).people),
    ...(recurringRows ?? []).map((row) => (row as { people?: unknown }).people),
  ]);

  const entries = (allEntries ?? []).map((row) => {
    const { people: _embed, ...entry } = row as Entry & { people?: unknown };
    return entry;
  }) as Entry[];
  const recurring = (recurringRows ?? []).map((row) => {
    const { people: _embed, ...rule } = row as Parameters<typeof toRecurringRule>[0] & {
      people?: unknown;
    };
    return toRecurringRule(rule);
  });

  const today = todayISO();
  const money = computePotNodeStats(tree, entries, today);
  const stats = new Map<string, PotNodeStat>();
  for (const node of tree) {
    const nodeMoney = money.get(node.id);
    stats.set(node.id, {
      id: node.id,
      name: node.name,
      parent_pot_id: node.parent_pot_id,
      balance: nodeMoney?.balance ?? 0,
      rollup: nodeMoney?.rollup ?? 0,
      allocated: nodeMoney?.allocated ?? 0,
      childCount: tree.filter((pot) => pot.parent_pot_id === node.id).length,
    });
  }

  const ancestors: { id: string; name: string }[] = [];
  let cursor: string | null = scope.parent_pot_id;
  for (let hops = 0; cursor && hops < 12; hops += 1) {
    const stat: PotNodeStat | undefined = stats.get(cursor);
    if (!stat) break;
    ancestors.unshift({ id: stat.id, name: stat.name });
    cursor = stat.parent_pot_id;
  }

  const nameById = new Map(tree.map((node) => [node.id, node.name]));
  const scopeIds = collectSubtreeIds(tree, scope.id);

  // Two views of the same money. `own` is entries that live on this jar.
  // `totals` is the whole jar including everything nested. Money that lives
  // on a sub-jar still counts here; it was never a split of this jar's pile.
  //
  // Transfers whose other half is inside the same subtree are internal, so they
  // are left out of the rolled-up In/Out. Counting them would make a jar look
  // like it had earned and spent money it only ever shuffled.
  const { own, totals } = computeJarTotals(scope.id, scopeIds, entries, today);
  const rules: UpcomingRule[] = recurring.map((rule) => ({
    id: rule.id,
    pot_id: rule.pot_id,
    direction: rule.direction,
    amount: rule.amount,
    person_id: rule.person_id,
    note: rule.note,
    frequency: rule.frequency,
    next_date: rule.next_date,
    end_date: rule.end_date,
    paused: rule.paused,
  }));
  const upcoming = buildUpcoming({
    entries,
    rules,
    scopeId: scope.id,
    subtreeIds: scopeIds,
    nameById,
    today,
  });

  let savedToAccount = false;
  if (userId) {
    const { data: saved, error: savedError } = await supabase
      .from("saved_jars")
      .select("pot_id")
      .eq("user_id", userId)
      .eq("pot_id", resolved.pot.id)
      .maybeSingle();

    if (savedError) {
      console.error("[getPotData] saved_jars lookup failed", savedError.message);
    }
    savedToAccount = Boolean(saved);
  }

  return {
    pot: scope,
    rootPot: { id: resolved.pot.id, name: resolved.pot.name },
    ancestors,
    tree: [...stats.values()],
    children: [...stats.values()].filter((n) => n.parent_pot_id === scope.id),
    permission: resolved.link.role,
    allowedPersonIds: resolved.link.allowed_person_ids,
    savedToAccount,
    people: (people ?? []) as Person[],
    entries: entries.filter((e) => e.pot_id === scope.id),
    own,
    totals,
    upcoming,
    // token_hash is deliberately never returned to clients.
    links: (links ?? []) as Omit<ShareLink, "token_hash">[],
  };
}
