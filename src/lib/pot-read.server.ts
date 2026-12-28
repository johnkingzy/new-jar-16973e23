import { getDb } from "./cf-env.server";
import {
  mapEntry,
  mapPerson,
  mapRecurring,
  mapShareLink,
  placeholders,
  type RawRow,
} from "@/db/mappers";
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
import { getJarSettings } from "./jar-settings.server";
import { applyDueRecurring } from "./recurring.server";
import { resolveScope } from "./pot-scope.server";

export async function getPotData(token: string, potId?: string | undefined) {
  const { resolved, scope, tree } = await resolveScope(token, potId);

  const db = await getDb();
  const [userId, settings] = await Promise.all([
    getOptionalUserId(),
    getJarSettings(resolved.pot.id),
  ]);
  const treeIds = tree.map((p) => p.id);
  const ph = placeholders(treeIds.length);

  // Before anything is counted: whatever fell due today becomes a real entry.
  await applyDueRecurring(resolved.pot.id, treeIds, settings.timezone);

  const [peopleRes, entriesRes, entryPeopleRes, linksRes, recurringRes, recurringPeopleRes] =
    await Promise.all([
      db
        .prepare(`SELECT * FROM people WHERE pot_id IN (${ph}) AND deleted_at IS NULL ORDER BY name`)
        .bind(...treeIds)
        .all<RawRow>(),
      db
        .prepare(
          `SELECT e.* FROM entries e
           LEFT JOIN entry_states es ON es.entry_id = e.id
           WHERE e.pot_id IN (${ph})
             AND e.deleted_at IS NULL
             AND COALESCE(es.state, 'posted') NOT IN ('void', 'matched')
           ORDER BY e.entry_date DESC, e.created_at DESC`,
        )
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
          `SELECT id, pot_id, label, role, allowed_person_ids, revoked
           FROM share_links
           WHERE pot_id = ? AND revoked = 0 AND COALESCE(label, '') <> '__mcp_internal__'`,
        )
        .bind(resolved.pot.id)
        .all<RawRow>(),
      db
        .prepare(`SELECT * FROM recurring_entries WHERE pot_id IN (${ph}) AND deleted_at IS NULL`)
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
    ...(entryPeopleRes.results ?? []).map(mapPerson),
    ...(recurringPeopleRes.results ?? []).map(mapPerson),
  ]);

  const entries: Entry[] = (entriesRes.results ?? []).map(mapEntry);
  const recurring = (recurringRes.results ?? []).map((row) => toRecurringRule(mapRecurring(row)));
  const links = (linksRes.results ?? []).map((row) => {
    const mapped = mapShareLink(row);
    const { token_hash: _th, ...rest } = mapped;
    return rest as Omit<ShareLink, "token_hash">;
  });

  const today = todayISO(settings.timezone);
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
    try {
      const saved = await db
        .prepare(`SELECT pot_id FROM saved_jars WHERE user_id = ? AND pot_id = ? LIMIT 1`)
        .bind(userId, resolved.pot.id)
        .first<{ pot_id: string }>();
      savedToAccount = Boolean(saved);
    } catch (err) {
      console.error("[getPotData] saved_jars lookup failed", err);
    }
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
    people,
    entries: entries.filter((e) => e.pot_id === scope.id),
    own,
    totals,
    upcoming,
    links,
    settings,
    today,
  };
}
