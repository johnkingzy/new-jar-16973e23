/**
 * Settled in/out for a jar and its descendants. Pure, so tests and the brain
 * tools can share the same rules getPotData uses without importing pots.server.
 */
import type { JarTotals } from "./jar-types";

export type TotalsTreeNode = {
  id: string;
  parent_pot_id: string | null;
};

export type TotalsEntry = {
  pot_id: string;
  direction: "in" | "out";
  amount: number;
  entry_date: string;
  transfer_pot_id: string | null;
};

/** The jar and everything nested inside it, as a set of ids. */
export function collectSubtreeIds(tree: TotalsTreeNode[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  // The tree isn't ordered, so sweep until nothing new is found. Bounded by the
  // same depth limit loadSubtree uses.
  for (let depth = 0; depth < 12; depth += 1) {
    let grew = false;
    for (const node of tree) {
      if (node.parent_pot_id && ids.has(node.parent_pot_id) && !ids.has(node.id)) {
        ids.add(node.id);
        grew = true;
      }
    }
    if (!grew) break;
  }
  return ids;
}

/**
 * `own` is money sitting on `scopeId` itself. `totals` is the subtree, skipping
 * transfers whose other half is also in the subtree (those only shuffle).
 *
 * `today` is YYYY-MM-DD. Future-dated rows are ignored, same as Activity.
 */
export function computeJarTotals(
  scopeId: string,
  subtreeIds: Set<string>,
  entries: TotalsEntry[],
  today: string,
): { own: JarTotals; totals: JarTotals } {
  const own: JarTotals = { in: 0, out: 0, balance: 0 };
  const totals: JarTotals = { in: 0, out: 0, balance: 0 };

  for (const entry of entries) {
    if (!subtreeIds.has(entry.pot_id)) continue;
    if (entry.entry_date > today) continue;

    const internal = Boolean(entry.transfer_pot_id && subtreeIds.has(entry.transfer_pot_id));

    if (entry.pot_id === scopeId) {
      if (entry.direction === "in") own.in += entry.amount;
      else own.out += entry.amount;
    }
    if (!internal) {
      if (entry.direction === "in") totals.in += entry.amount;
      else totals.out += entry.amount;
    }
  }

  own.balance = own.in - own.out;
  totals.balance = totals.in - totals.out;
  return { own, totals };
}

/** Major units from EntryForm / the pet composer, stored as integer minor units. */
export function toMinorUnits(major: number): number {
  return Math.round(major * 100);
}

export type PotNodeMoney = {
  balance: number;
  rollup: number;
  allocated: number;
};

/**
 * Per-jar settled balance, plus how much of it was moved into a direct child.
 * `rollup` adds each jar's own balance onto itself and its ancestors, which is
 * the inside-jar tile. Overview's external total stays on `computeJarTotals`.
 */
export function computePotNodeStats(
  tree: TotalsTreeNode[],
  entries: TotalsEntry[],
  today: string,
): Map<string, PotNodeMoney> {
  const balance = new Map<string, number>();
  const allocated = new Map<string, number>();
  const parentOf = new Map<string, string | null>();
  for (const node of tree) {
    balance.set(node.id, 0);
    allocated.set(node.id, 0);
    parentOf.set(node.id, node.parent_pot_id);
  }

  for (const entry of entries) {
    if (!balance.has(entry.pot_id) || entry.entry_date > today) continue;
    const delta = entry.direction === "in" ? entry.amount : -entry.amount;
    balance.set(entry.pot_id, (balance.get(entry.pot_id) ?? 0) + delta);
    if (entry.direction === "out" && entry.transfer_pot_id) {
      allocated.set(entry.pot_id, (allocated.get(entry.pot_id) ?? 0) + entry.amount);
    }
  }

  const rollup = new Map<string, number>();
  for (const node of tree) rollup.set(node.id, 0);
  for (const node of tree) {
    const own = balance.get(node.id) ?? 0;
    let cursor: string | null = node.id;
    for (let hops = 0; cursor && hops < 12; hops += 1) {
      if (!rollup.has(cursor)) break;
      rollup.set(cursor, (rollup.get(cursor) ?? 0) + own);
      cursor = parentOf.get(cursor) ?? null;
    }
  }

  const stats = new Map<string, PotNodeMoney>();
  for (const node of tree) {
    stats.set(node.id, {
      balance: balance.get(node.id) ?? 0,
      rollup: rollup.get(node.id) ?? 0,
      allocated: allocated.get(node.id) ?? 0,
    });
  }
  return stats;
}
