import crypto from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { LinkableJar } from "./jar-types";
import { collectSubtreeIds } from "./jar-totals";
import { adoptOutsidePeople } from "./people-repair.server";
import { toPotConfig, type EntryDirection, type PotRow } from "./pot-types";
import { getOptionalUserId, requireUserId } from "./session.server";
import { loadSubtree, resolveScope } from "./pot-scope.server";

export async function createSubJar(
  token: string,
  input: {
    parentPotId?: string | undefined;
    name: string;
    currency?: string | undefined;
    currencySymbol?: string | undefined;
  },
) {
  const { resolved, scope } = await resolveScope(token, input.parentPotId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can add sub-jars");

  const supabase = supabaseAdmin;
  const { data, error } = await supabase
    .from("pots")
    .insert({
      name: input.name,
      currency: input.currency ?? resolved.pot.currency,
      currency_symbol: input.currencySymbol ?? resolved.pot.currency_symbol,
      owner_user_id: resolved.ownerUserId,
      parent_pot_id: scope.id,
    })
    .select()
    .single();

  if (error || !data) throw new Error("Failed to create sub-jar");
  return toPotConfig(data);
}

/**
 * The signed-in user's own jars that could be moved inside this one, so the UI
 * can offer a list to pick from instead of asking for a pasted link.
 *
 * Only standalone jars they own are eligible, and never a jar that is already
 * part of this tree.
 */
export async function listLinkableJars(
  token: string,
  potId?: string | undefined,
): Promise<LinkableJar[]> {
  const { resolved, tree } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") return [];

  const userId = await getOptionalUserId();
  if (!userId) return [];

  const supabase = supabaseAdmin;
  const { data, error } = await supabase
    .from("saved_jars")
    .select("pot_id, pots(id, name, currency, currency_symbol, parent_pot_id, owner_user_id)")
    .eq("user_id", userId)
    .eq("role", "owner");

  if (error) throw new Error("Couldn't load your jars.");

  const treeIds = new Set(tree.map((p) => p.id));

  return (data ?? []).flatMap((row) => {
    const pot = row.pots as unknown as PotRow | null;
    if (!pot) return [];
    // Ownership is checked against the jar itself, not the saved role, so a
    // revoked or downgraded link can't be used to move somebody else's jar.
    if (pot.owner_user_id !== userId) return [];
    if (pot.parent_pot_id) return [];
    if (treeIds.has(pot.id)) return [];
    return [
      {
        id: pot.id,
        name: pot.name,
        currency: pot.currency,
        currency_symbol: pot.currency_symbol,
      },
    ];
  });
}

/**
 * Places an existing standalone jar inside this tree. The caller must hold the
 * owner link of this jar and own the jar being moved, the jar must not already
 * live inside another one, and the move must never create a loop (a jar
 * containing itself).
 */
export async function linkSubJar(
  token: string,
  parentPotId: string | undefined,
  childPotId: string,
): Promise<{ ok: true; potId: string; name: string }> {
  const userId = await requireUserId();
  const { resolved, scope, tree } = await resolveScope(token, parentPotId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can link jars");

  const supabase = supabaseAdmin;
  const { data: child } = await supabase
    .from("pots")
    .select("*")
    .eq("id", childPotId)
    .maybeSingle();

  if (!child) throw new Error("That jar doesn't exist anymore");
  if (child.owner_user_id !== userId) {
    throw new Error("You can only move a jar you own into another jar");
  }
  if (child.id === scope.id || child.id === resolved.pot.id) {
    throw new Error("That's this jar");
  }
  if (child.parent_pot_id) throw new Error("That jar is already inside another jar");

  // If the jar we're attaching has the current jar anywhere beneath it, the
  // tree would become a circle.
  const childTree = await loadSubtree(child.id);
  if (childTree.some((p) => p.id === scope.id || p.id === resolved.pot.id)) {
    throw new Error("Can't link a jar inside itself");
  }

  // People named on either side but living outside the joined tree get a home
  // on the link root before the jars are joined. A failure leaves the tree as
  // it was, so the same link can be tried again.
  const joinedIds = [...new Set([...tree.map((pot) => pot.id), ...childTree.map((pot) => pot.id)])];
  await adoptOutsidePeople(resolved.pot.id, joinedIds);

  const { error } = await supabase
    .from("pots")
    .update({ parent_pot_id: scope.id })
    .eq("id", child.id);
  if (error) throw new Error("Failed to link jar");
  return { ok: true, potId: child.id, name: child.name };
}

/**
 * Takes a sub-jar back out of the tree without deleting it: the jar keeps its
 * entries and its own share links, so it works standalone again. The transfer
 * entries that fed it stay as history on both sides.
 */
export async function unlinkSubJar(token: string, potId: string) {
  const { resolved, scope, tree } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can unlink jars");
  if (!scope.parent_pot_id) throw new Error("The top jar can't be unlinked");

  // The jar and everything nested in it leave together. Anyone still named on
  // the jars that stay is given a home on the direct parent first.
  const leaving = collectSubtreeIds(tree, scope.id);
  const remainingTreeIds = tree.map((pot) => pot.id).filter((id) => !leaving.has(id));
  await adoptOutsidePeople(scope.parent_pot_id, remainingTreeIds);

  const { error } = await supabaseAdmin
    .from("pots")
    .update({ parent_pot_id: null })
    .eq("id", scope.id);
  if (error) throw new Error("Failed to unlink jar");
  return { ok: true };
}

export async function renameSubJar(token: string, potId: string, name: string) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can rename jars");
  const supabase = supabaseAdmin;
  const { error } = await supabase.from("pots").update({ name }).eq("id", scope.id);
  if (error) throw new Error("Failed to rename jar");
  return { ok: true };
}

export async function deleteSubJar(token: string, potId: string) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can delete jars");
  if (scope.id === resolved.pot.id) throw new Error("You can't delete the top jar from here");

  const supabase = supabaseAdmin;
  // Sweep Storage and xAI before the pot row cascades. Dynamic import keeps
  // pots.server out of the brain module cycle (brain already imports createEntry).
  const { onPotDeleted } = await import("@/brain/sources.server");
  await onPotDeleted(scope.id);
  // Deleting a sub-jar also undoes the allocations that fed it, so the parent
  // jar's balance goes back to what it was before the money was set aside.
  await supabase.from("entries").delete().eq("transfer_pot_id", scope.id);
  const { error } = await supabase.from("pots").delete().eq("id", scope.id);
  if (error) throw new Error("Failed to delete jar");
  return { ok: true };
}

/**
 * Moves money between the open jar and a direct child as a linked pair of
 * entries. The house total does not change: parent own goes down and the child
 * goes up, or the reverse. `direction: "in"` files into the child, `"out"`
 * pulls it back.
 */
export async function allocateToSubJar(
  token: string,
  input: {
    fromPotId?: string | undefined;
    toPotId?: string | undefined;
    newSubJarName?: string | undefined;
    direction?: EntryDirection | undefined;
    amount: number;
    entryDate: string;
    note?: string | undefined;
  },
) {
  const { resolved, scope, tree } = await resolveScope(token, input.fromPotId);
  const role = resolved.link.role;
  if (role !== "owner" && role !== "editor") {
    throw new Error("Not allowed to move money between jars");
  }

  const intoChild = (input.direction ?? "in") === "in";
  let child: { id: string; name: string } | undefined;
  let createdId: string | undefined;

  if (input.newSubJarName) {
    if (!intoChild) throw new Error("Start a jar by dropping in, not taking out");
    const created = await createSubJar(token, {
      parentPotId: scope.id,
      name: input.newSubJarName,
    });
    createdId = created.id;
    child = { id: created.id, name: created.name };
  } else {
    const match = input.toPotId ? tree.find((p) => p.id === input.toPotId) : undefined;
    if (!match || match.parent_pot_id !== scope.id) {
      throw new Error("That jar isn't inside this one");
    }
    child = { id: match.id, name: match.name };
  }

  const supabase = supabaseAdmin;
  const group = crypto.randomUUID();
  const parentNote = input.note ?? (intoChild ? `To ${child.name}` : `From ${child.name}`);
  const childNote = input.note ?? (intoChild ? `From ${scope.name}` : `To ${scope.name}`);

  try {
    const { data, error } = await supabase
      .from("entries")
      .insert([
        {
          pot_id: scope.id,
          direction: (intoChild ? "out" : "in") as EntryDirection,
          amount: input.amount,
          entry_date: input.entryDate,
          note: parentNote,
          transfer_pot_id: child.id,
          transfer_group: group,
        },
        {
          pot_id: child.id,
          direction: (intoChild ? "in" : "out") as EntryDirection,
          amount: input.amount,
          entry_date: input.entryDate,
          note: childNote,
          transfer_pot_id: scope.id,
          transfer_group: group,
        },
      ])
      .select("id, pot_id, transfer_group");

    if (error || !data || data.length !== 2) throw new Error("Failed to move the money");
    const parentRow = data.find((row) => row.pot_id === scope.id);
    const childRow = data.find((row) => row.pot_id === child.id);
    if (!parentRow || !childRow) throw new Error("Failed to move the money");
    const outRow = intoChild ? parentRow : childRow;
    const inRow = intoChild ? childRow : parentRow;
    return {
      ok: true as const,
      transferGroup: outRow.transfer_group ?? group,
      outEntryId: outRow.id,
      inEntryId: inRow.id,
      jarName: child.name,
    };
  } catch (err) {
    if (createdId) {
      await supabase.from("pots").delete().eq("id", createdId);
    }
    throw err;
  }
}
