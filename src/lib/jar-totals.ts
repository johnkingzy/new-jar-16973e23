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
