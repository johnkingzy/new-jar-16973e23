import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import crypto from "crypto";
import { getOptionalUserId, requireUserId } from "./session.server";

import type { LinkableJar, UpcomingItem } from "./jar-types";
import { collectSubtreeIds, computeJarTotals } from "./jar-totals";
import {
  advanceDate,
  isRecurrenceFrequency,
  nextOccurrenceFrom,
  type RecurrenceFrequency,
} from "./recurrence";
import { ROLE_RANK, type ShareRole } from "./roles";

export { collectSubtreeIds, computeJarTotals } from "./jar-totals";

export type EntryDirection = "in" | "out";

export interface PotConfig {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  parent_pot_id: string | null;
}

export interface Person {
  id: string;
  pot_id: string;
  name: string;
  note: string | null;
  archived: boolean;
}

export function asPerson(row: unknown): Person | null {
  if (!row || typeof row !== "object") return null;
  const rec = row as Record<string, unknown>;
  if (typeof rec["id"] !== "string" || typeof rec["name"] !== "string") return null;
  return {
    id: rec["id"],
    pot_id: typeof rec["pot_id"] === "string" ? rec["pot_id"] : "",
    name: rec["name"],
    note: typeof rec["note"] === "string" ? rec["note"] : null,
    archived: Boolean(rec["archived"]),
  };
}

/** People on the tree, plus anyone named on an entry/repeat even if their jar is gone. */
export function mergePeople(base: Person[], extras: unknown[]): Person[] {
  const byId = new Map(base.map((person) => [person.id, person]));
  for (const extra of extras) {
    const person = Array.isArray(extra) ? asPerson(extra[0]) : asPerson(extra);
    if (person && !byId.has(person.id)) byId.set(person.id, person);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface Entry {
  id: string;
  pot_id: string;
  direction: EntryDirection;
  amount: number;
  person_id: string | null;
  entry_date: string;
  note: string | null;
  created_at: string;
  transfer_pot_id: string | null;
  transfer_group: string | null;
  recurring_entry_id: string | null;
}

/** A repeat: the rule that books an entry each time it falls due. */
export interface RecurringRule {
  id: string;
  pot_id: string;
  direction: EntryDirection;
  amount: number;
  person_id: string | null;
  note: string | null;
  frequency: RecurrenceFrequency;
  next_date: string;
  end_date: string | null;
  paused: boolean;
}

type RecurringRow = Database["public"]["Tables"]["recurring_entries"]["Row"];

/**
 * `frequency` is a text column with a CHECK constraint rather than a Postgres
 * enum, so the row type is `string`. Anything unrecognised is treated as monthly
 * instead of thrown away: dropping the rule silently would stop a jar booking
 * money it is expecting.
 */
function toRecurringRule(row: RecurringRow): RecurringRule {
  return {
    id: row.id,
    pot_id: row.pot_id,
    direction: row.direction,
    amount: row.amount,
    person_id: row.person_id,
    note: row.note,
    frequency: isRecurrenceFrequency(row.frequency) ? row.frequency : "monthly",
    next_date: row.next_date,
    end_date: row.end_date,
    paused: row.paused,
  };
}

export interface ShareLink {
  id: string;
  pot_id: string;
  token_hash: string;
  label: string | null;
  role: ShareRole;
  allowed_person_ids: string[];
  revoked: boolean;
}

export interface ResolvedLink {
  pot: PotConfig;
  link: ShareLink;
  ownerUserId: string | null;
}

let adminClient: ReturnType<typeof createClient<Database>> | undefined;

function getAdminClient() {
  if (!adminClient) {
    adminClient = createClient<Database>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  }
  return adminClient;
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export async function resolveLink(token: string): Promise<ResolvedLink | null> {
  const supabase = getAdminClient();
  const tokenHash = hashToken(token);

  const { data, error } = await supabase
    .from("share_links")
    .select("*, pots(*)")
    .eq("token_hash", tokenHash)
    .eq("revoked", false)
    .single();

  if (error || !data) return null;

  const link: ShareLink = {
    id: data.id,
    pot_id: data.pot_id,
    token_hash: data.token_hash,
    label: data.label,
    role: data.role as ShareRole,
    allowed_person_ids: data.allowed_person_ids ?? [],
    revoked: data.revoked,
  };

  const potRow = data.pots as unknown as Database["public"]["Tables"]["pots"]["Row"];

  return { pot: toPotConfig(potRow), link, ownerUserId: potRow.owner_user_id };
}

export async function createPot(input: {
  name: string;
  currency: string;
  currencySymbol: string;
}): Promise<{ pot: PotConfig; token: string; linkedToAccount: boolean }> {
  const supabase = getAdminClient();
  const userId = await getOptionalUserId();

  const { data: pot, error: potError } = await supabase
    .from("pots")
    .insert({
      name: input.name,
      currency: input.currency,
      currency_symbol: input.currencySymbol,
      owner_user_id: userId,
    })
    .select()
    .single();

  if (potError || !pot) throw new Error("Failed to create pot");

  const ownerToken = generateToken();
  const { error: linkError } = await supabase.from("share_links").insert({
    pot_id: pot.id,
    token_hash: hashToken(ownerToken),
    role: "owner",
    label: "Owner",
  });

  if (linkError) throw new Error("Failed to create owner link");

  const { error: personError } = await supabase.from("people").insert({
    pot_id: pot.id,
    name: "Someone",
  });
  if (personError) throw new Error("Failed to create the first person");

  if (userId) {
    await upsertSavedJar(userId, pot.id, ownerToken, "owner");
  }

  return {
    pot: toPotConfig(pot),
    token: ownerToken,
    linkedToAccount: Boolean(userId),
  };
}

export type PotNodeStat = {
  id: string;
  name: string;
  parent_pot_id: string | null;
  /** Settled balance of this jar alone, in minor units. */
  balance: number;
  /** Settled balance of this jar plus every jar nested inside it. */
  rollup: number;
  /** Total moved from this jar into its direct sub-jars. */
  allocated: number;
  childCount: number;
};

export type PotRow = Database["public"]["Tables"]["pots"]["Row"];

function toPotConfig(row: PotRow): PotConfig {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    currency_symbol: row.currency_symbol,
    parent_pot_id: row.parent_pot_id,
  };
}

/** Every jar in the tree rooted at `rootId`, including the root itself. */
export async function loadSubtree(rootId: string): Promise<PotRow[]> {
  const supabase = getAdminClient();
  const { data: root } = await supabase.from("pots").select("*").eq("id", rootId).maybeSingle();
  if (!root) return [];

  const all: PotRow[] = [root];
  let frontier = [rootId];
  // Depth-bounded so a cycle introduced by bad data can never spin forever.
  for (let depth = 0; depth < 12 && frontier.length > 0; depth += 1) {
    const { data: children } = await supabase
      .from("pots")
      .select("*")
      .in("parent_pot_id", frontier);
    const fresh = (children ?? []).filter((c) => !all.some((p) => p.id === c.id));
    if (fresh.length === 0) break;
    all.push(...fresh);
    frontier = fresh.map((c) => c.id);
  }
  return all;
}

/**
 * A share link grants access to the whole tree beneath the jar it points at, so
 * every read and write resolves the link first and then checks that the jar it
 * is asked to act on really is inside that tree.
 */
export async function resolveScope(
  token: string,
  potId?: string | undefined,
): Promise<{ resolved: ResolvedLink; scope: PotConfig; tree: PotRow[] }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");

  const tree = await loadSubtree(resolved.pot.id);
  if (!potId || potId === resolved.pot.id) {
    return { resolved, scope: resolved.pot, tree };
  }

  const match = tree.find((p) => p.id === potId);
  if (!match) throw new Error("That jar isn't part of this link");
  return { resolved, scope: toPotConfig(match), tree };
}

const isSettled = (date: string) => date <= todayISO();
function todayISO() {
  return new Date().toISOString().split("T")[0] ?? "";
}

/** A repeat that has run past its end date is finished, not due. */
function isFinished(rule: RecurringRule): boolean {
  return Boolean(rule.end_date && rule.next_date > rule.end_date);
}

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
  const supabase = getAdminClient();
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

export async function getPotData(token: string, potId?: string | undefined) {
  const { resolved, scope, tree } = await resolveScope(token, potId);

  const supabase = getAdminClient();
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

  // Self-heal: If any people are referenced on entries in this tree, but their pot_id sits
  // outside the tree (e.g. from an unlinked jar), adopt them to this jar so they officially
  // belong to the people tree and can be edited/managed and seen by the Brain.
  if (resolved.link.role === "owner") {
    const unparented = people.filter((p) => !treeIds.includes(p.pot_id));
    if (unparented.length > 0) {
      const existingNames = new Set(
        people.filter((p) => treeIds.includes(p.pot_id)).map((p) => p.name.toLowerCase()),
      );
      for (const p of unparented) {
        if (existingNames.has(p.name.toLowerCase())) continue;

        // Check if the original jar also has entries or repeats for this person.
        // If it does, we MUST NOT steal the person from that jar; instead, clone the
        // person for this jar and repoint this tree's entries and repeats to the clone.
        const [{ count: origEntries }, { count: origRecurring }] = await Promise.all([
          supabase
            .from("entries")
            .select("id", { count: "exact", head: true })
            .eq("pot_id", p.pot_id)
            .eq("person_id", p.id),
          supabase
            .from("recurring_entries")
            .select("id", { count: "exact", head: true })
            .eq("pot_id", p.pot_id)
            .eq("person_id", p.id),
        ]);

        const usedInOriginal = (origEntries ?? 0) > 0 || (origRecurring ?? 0) > 0;

        if (usedInOriginal) {
          const { data: cloned } = await supabase
            .from("people")
            .insert({ pot_id: resolved.pot.id, name: p.name, note: p.note, archived: p.archived })
            .select()
            .single();

          if (cloned) {
            existingNames.add(p.name.toLowerCase());
            await Promise.all([
              supabase
                .from("entries")
                .update({ person_id: cloned.id })
                .in("pot_id", treeIds)
                .eq("person_id", p.id),
              supabase
                .from("recurring_entries")
                .update({ person_id: cloned.id })
                .in("pot_id", treeIds)
                .eq("person_id", p.id),
            ]);
            p.id = cloned.id;
            p.pot_id = resolved.pot.id;
          }
        } else {
          existingNames.add(p.name.toLowerCase());
          await supabase.from("people").update({ pot_id: resolved.pot.id }).eq("id", p.id);
          p.pot_id = resolved.pot.id;
        }
      }
    }
  }
  const entries = (allEntries ?? []).map((row) => {
    const { people: _embed, ...entry } = row as Entry & { people?: unknown };
    return entry;
  }) as Entry[];
  const recurring = (recurringRows ?? []).map((row) => {
    const { people: _embed, ...rule } = row as RecurringRow & { people?: unknown };
    return toRecurringRule(rule);
  });

  const stats = new Map<string, PotNodeStat>();
  for (const node of tree) {
    stats.set(node.id, {
      id: node.id,
      name: node.name,
      parent_pot_id: node.parent_pot_id,
      balance: 0,
      rollup: 0,
      allocated: 0,
      childCount: tree.filter((p) => p.parent_pot_id === node.id).length,
    });
  }
  for (const entry of entries) {
    const stat = stats.get(entry.pot_id);
    if (!stat || !isSettled(entry.entry_date)) continue;
    stat.balance += entry.direction === "in" ? entry.amount : -entry.amount;
    if (entry.direction === "out" && entry.transfer_pot_id) stat.allocated += entry.amount;
  }
  // Roll each jar's own balance up through its ancestors.
  for (const node of tree) {
    let cursor: string | null = node.id;
    const own = stats.get(node.id)?.balance ?? 0;
    for (let hops = 0; cursor && hops < 12; hops += 1) {
      const stat: PotNodeStat | undefined = stats.get(cursor);
      if (!stat) break;
      stat.rollup += own;
      cursor = stat.parent_pot_id;
    }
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
  const { own, totals } = computeJarTotals(scope.id, scopeIds, entries, todayISO());
  const upcoming: UpcomingItem[] = [];

  for (const entry of entries) {
    if (!scopeIds.has(entry.pot_id)) continue;
    if (isSettled(entry.entry_date)) continue;

    const internal = Boolean(entry.transfer_pot_id && scopeIds.has(entry.transfer_pot_id));
    // Future-dated. An internal transfer doesn't change what the jar is worth,
    // so it would only be noise in a list of what's coming.
    if (internal && entry.pot_id !== scope.id) continue;
    upcoming.push({
      key: `entry:${entry.id}`,
      kind: "entry",
      entryId: entry.id,
      ruleId: entry.recurring_entry_id,
      potId: entry.pot_id,
      jarName: entry.pot_id === scope.id ? null : (nameById.get(entry.pot_id) ?? null),
      direction: entry.direction,
      amount: entry.amount,
      personId: entry.person_id,
      note: entry.note,
      date: entry.entry_date,
      frequency: null,
      paused: false,
      isTransfer: Boolean(entry.transfer_pot_id),
    });
  }

  // The next occurrence of each repeat, shown before it exists as an entry. Only
  // ever one per rule: the point is "what's coming next", not a calendar.
  for (const rule of recurring) {
    if (!scopeIds.has(rule.pot_id)) continue;
    if (isFinished(rule)) continue;
    upcoming.push({
      key: `rule:${rule.id}`,
      kind: "recurring",
      entryId: null,
      ruleId: rule.id,
      potId: rule.pot_id,
      jarName: rule.pot_id === scope.id ? null : (nameById.get(rule.pot_id) ?? null),
      direction: rule.direction,
      amount: rule.amount,
      personId: rule.person_id,
      note: rule.note,
      // A paused repeat can be sitting on a date that has already passed. Showing
      // today keeps it at the top of the list where it can be resumed.
      date: rule.paused && rule.next_date < todayISO() ? todayISO() : rule.next_date,
      frequency: rule.frequency,
      paused: rule.paused,
      isTransfer: false,
    });
  }

  upcoming.sort((a, b) => a.date.localeCompare(b.date));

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

  const supabase = getAdminClient();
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

  const supabase = getAdminClient();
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
  const { resolved, scope } = await resolveScope(token, parentPotId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can link jars");

  const supabase = getAdminClient();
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
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can unlink jars");
  if (!scope.parent_pot_id) throw new Error("The top jar can't be unlinked");

  const supabase = getAdminClient();

  // If people on this unlinked sub-jar are referenced by entries remaining on the parent
  // tree, and they have no entries in this sub-jar, adopt them to the parent jar so they
  // don't get orphaned outside the parent tree.
  const { data: peopleOnSubJar } = await supabase
    .from("people")
    .select("id, name")
    .eq("pot_id", scope.id);

  if (peopleOnSubJar && peopleOnSubJar.length > 0) {
    const parentTree = await loadSubtree(resolved.pot.id);
    const remainingTreeIds = parentTree.map((p) => p.id).filter((id) => id !== scope.id);

    for (const person of peopleOnSubJar) {
      const [{ count: inRemaining }, { count: inSubJar }] = await Promise.all([
        supabase
          .from("entries")
          .select("id", { count: "exact", head: true })
          .in("pot_id", remainingTreeIds)
          .eq("person_id", person.id),
        supabase
          .from("entries")
          .select("id", { count: "exact", head: true })
          .eq("pot_id", scope.id)
          .eq("person_id", person.id),
      ]);

      if ((inRemaining ?? 0) > 0 && (inSubJar ?? 0) === 0) {
        await supabase.from("people").update({ pot_id: scope.parent_pot_id }).eq("id", person.id);
      }
    }
  }

  const { error } = await supabase.from("pots").update({ parent_pot_id: null }).eq("id", scope.id);
  if (error) throw new Error("Failed to unlink jar");
  return { ok: true };
}

export async function renameSubJar(token: string, potId: string, name: string) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can rename jars");
  const supabase = getAdminClient();
  const { error } = await supabase.from("pots").update({ name }).eq("id", scope.id);
  if (error) throw new Error("Failed to rename jar");
  return { ok: true };
}

export async function deleteSubJar(token: string, potId: string) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can delete jars");
  if (scope.id === resolved.pot.id) throw new Error("You can't delete the top jar from here");

  const supabase = getAdminClient();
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

  const supabase = getAdminClient();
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

/**
 * Just enough about a jar to ask "do you want to save this one?" by name.
 *
 * Deliberately not `getPotData`: that pulls entries, people and every share link
 * for a screen that only needs a name and a role, and it's the page the user
 * already found slow. `null` means the link no longer resolves, which lets the
 * caller drop a stale pending claim instead of prompting for a dead jar.
 *
 * Safe to call unauthenticated: it reveals nothing the token doesn't already
 * grant, since holding the token is itself the right to open the jar.
 */
export async function previewJar(token: string): Promise<{ name: string; role: ShareRole } | null> {
  const resolved = await resolveLink(token);
  if (!resolved) return null;
  return { name: resolved.pot.name, role: resolved.link.role };
}

async function upsertSavedJar(userId: string, potId: string, token: string, role: ShareRole) {
  const supabase = getAdminClient();
  const { error } = await supabase
    .from("saved_jars")
    .upsert({ user_id: userId, pot_id: potId, token, role }, { onConflict: "user_id,pot_id" });
  if (error) throw new Error("Failed to save jar to this email");
}

export async function claimJar(
  token: string,
): Promise<{ ok: true; alreadyLinked: boolean; role: ShareRole; potName: string }> {
  const userId = await requireUserId();
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("This link doesn't work anymore.");

  const role = resolved.link.role;
  const supabase = getAdminClient();

  const { data: existing } = await supabase
    .from("saved_jars")
    .select("role")
    .eq("user_id", userId)
    .eq("pot_id", resolved.pot.id)
    .maybeSingle();

  const existingRole = (existing?.role as ShareRole | undefined) ?? null;
  const alreadyLinked = existingRole !== null;

  // Only an owner link takes ownership of the jar. A viewer or editor claiming a
  // jar records their access without ever becoming the owner.
  if (role === "owner") {
    const { data: pot, error: potError } = await supabase
      .from("pots")
      .select("id, owner_user_id")
      .eq("id", resolved.pot.id)
      .single();

    if (potError || !pot) throw new Error("Jar not found");

    if (pot.owner_user_id && pot.owner_user_id !== userId) {
      throw new Error("This jar is already saved to a different email.");
    }

    if (!pot.owner_user_id) {
      const { data: updated, error: updateError } = await supabase
        .from("pots")
        .update({ owner_user_id: userId })
        .eq("id", pot.id)
        .is("owner_user_id", null)
        .select("id")
        .maybeSingle();

      if (updateError) throw new Error("Couldn't save this jar to your email.");
      if (!updated) {
        // Someone claimed it between our read and write.
        const { data: again } = await supabase
          .from("pots")
          .select("owner_user_id")
          .eq("id", pot.id)
          .maybeSingle();
        if (again?.owner_user_id !== userId) {
          throw new Error("This jar is already saved to a different email.");
        }
      }
    }
  }

  // Keep the strongest access this user has ever claimed for the jar.
  if (existingRole && ROLE_RANK[existingRole] > ROLE_RANK[role]) {
    return { ok: true, alreadyLinked, role: existingRole, potName: resolved.pot.name };
  }

  await upsertSavedJar(userId, resolved.pot.id, token, role);
  return { ok: true, alreadyLinked, role, potName: resolved.pot.name };
}

export type SavedJar = {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  created_at: string;
  token: string;
  role: ShareRole;
};

async function mintOwnerToken(potId: string): Promise<string> {
  const supabase = getAdminClient();
  const token = generateToken();
  const { error } = await supabase.from("share_links").insert({
    pot_id: potId,
    token_hash: hashToken(token),
    role: "owner",
    label: "Saved jar",
  });
  if (error) throw new Error("Couldn't open this jar.");
  return token;
}

export async function listMyJars(): Promise<SavedJar[]> {
  const userId = await requireUserId();
  const supabase = getAdminClient();

  const { data: saved, error: savedError } = await supabase
    .from("saved_jars")
    .select(
      "pot_id, token, role, pots(id, name, currency, currency_symbol, created_at, owner_user_id, parent_pot_id)",
    )
    .eq("user_id", userId);

  if (savedError) throw new Error("Couldn't load your jars.");
  if (!saved || saved.length === 0) return [];

  // Resolve every saved token in a handful of queries instead of one per jar.
  // Chunked because each hash is 64 hex chars and a long `in.(...)` filter can
  // blow past the gateway's URL length limit.
  const HASH_CHUNK = 50;
  const hashes = saved.map((row) => hashToken(row.token));
  const liveByHash = new Map<string, { token_hash: string; pot_id: string; role: string }>();

  for (let i = 0; i < hashes.length; i += HASH_CHUNK) {
    const { data: liveLinks, error: linksError } = await supabase
      .from("share_links")
      .select("token_hash, pot_id, role")
      .in("token_hash", hashes.slice(i, i + HASH_CHUNK))
      .eq("revoked", false);

    // Never treat a failed lookup as "access revoked" -- that would delete every
    // saved jar below. Fail the read instead.
    if (linksError) throw new Error("Couldn't load your jars.");
    for (const link of liveLinks ?? []) liveByHash.set(link.token_hash, link);
  }

  const jars: SavedJar[] = [];
  const deadPotIds: string[] = [];
  // Bookkeeping writes, deferred so they run together at the end.
  const bookkeeping: Promise<unknown>[] = [];

  for (const [index, row] of saved.entries()) {
    const pot = row.pots as unknown as PotRow | null;
    if (!pot) continue;
    // A jar that now lives inside another one is reached through its parent, so
    // listing it again at the top level would suggest two separate jars.
    if (pot.parent_pot_id) continue;

    const storedRole = row.role as ShareRole;
    const isVerifiedOwner = pot.owner_user_id === userId;
    const live = liveByHash.get(hashes[index]!);

    let token: string;
    let role: ShareRole;
    let changed = false;

    if (live && live.pot_id === pot.id) {
      // Follow the link's current role: an owner who downgrades a share link in
      // place expects that to take effect. (claimJar refuses to downgrade because
      // there the user is presenting a *different, weaker* link for a jar they
      // already hold stronger access to.)
      token = row.token;
      role = live.role as ShareRole;
      changed = role !== storedRole;
    } else if (isVerifiedOwner && storedRole === "owner") {
      // The saved token stopped working. Only ever re-mint for the *verified
      // owner*: minting for a revoked viewer/editor link would hand out owner
      // access and defeat revocation entirely.
      token = await mintOwnerToken(pot.id);
      role = "owner";
      changed = true;
    } else {
      // Access was revoked. Stop listing a jar we can no longer open.
      deadPotIds.push(pot.id);
      continue;
    }

    if (changed) {
      bookkeeping.push(upsertSavedJar(userId, pot.id, token, role));
    }

    jars.push({
      id: pot.id,
      name: pot.name,
      currency: pot.currency,
      currency_symbol: pot.currency_symbol,
      created_at: pot.created_at,
      token,
      role,
    });
  }

  if (deadPotIds.length > 0) {
    // PostgREST builders resolve to { error } instead of rejecting, so this needs
    // its own check rather than relying on the rejection handling below.
    bookkeeping.push(
      (async () => {
        const { error } = await supabase
          .from("saved_jars")
          .delete()
          .eq("user_id", userId)
          .in("pot_id", deadPotIds);
        if (error) throw new Error(error.message);
      })(),
    );
  }

  // Bookkeeping is best-effort: a failed write must not sink an otherwise-good
  // read. Role is recomputed from the live link on every call, so a stale row
  // self-heals. The costs of a persistent failure are a leaked owner link per
  // load and a revoked jar lingering in the list, so log rather than stay silent.
  const settled = await Promise.allSettled(bookkeeping);
  for (const result of settled) {
    if (result.status === "rejected") {
      console.error("[listMyJars] bookkeeping write failed", result.reason);
    }
  }

  return jars.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function createEntry(
  token: string,
  input: {
    potId?: string | undefined;
    direction: EntryDirection;
    amount: number;
    personId: string;
    entryDate: string;
    note?: string | undefined;
    recurrence?: { frequency: RecurrenceFrequency; endDate?: string | undefined } | undefined;
  },
): Promise<{ ok: true; recurring: boolean; entryId: string | null; jarName: string | null }> {
  const { resolved, scope, tree } = await resolveScope(token, input.potId);

  const role = resolved.link.role;
  if (role === "viewer") throw new Error("Not allowed to add entries");
  if (role === "scoped_editor" && !resolved.link.allowed_person_ids.includes(input.personId)) {
    throw new Error("Not allowed to add entries for this person");
  }

  const supabase = getAdminClient();

  const { data: person } = await supabase
    .from("people")
    .select("id, pot_id")
    .eq("id", input.personId)
    .maybeSingle();
  if (!person) throw new Error("Person not found");

  const treeIds = tree.map((p) => p.id);
  if (!treeIds.includes(person.pot_id)) {
    const [{ count: entryCount }, { count: recurringCount }] = await Promise.all([
      supabase
        .from("entries")
        .select("id", { count: "exact", head: true })
        .in("pot_id", treeIds)
        .eq("person_id", input.personId),
      supabase
        .from("recurring_entries")
        .select("id", { count: "exact", head: true })
        .in("pot_id", treeIds)
        .eq("person_id", input.personId),
    ]);
    const isTaggedInTree = (entryCount ?? 0) > 0 || (recurringCount ?? 0) > 0;
    if (!isTaggedInTree) {
      throw new Error("Person not found");
    }
  }

  if (input.recurrence) {
    if (input.recurrence.endDate && input.recurrence.endDate < input.entryDate) {
      throw new Error("The end date is before the first payment");
    }

    // Recorded as a rule only. Booking the whole series up front would mean
    // deleting rows to pause or cancel it, and the point of a repeat is that
    // stopping it leaves what already happened alone.
    const { error: ruleError } = await supabase.from("recurring_entries").insert({
      pot_id: scope.id,
      direction: input.direction,
      amount: input.amount,
      person_id: input.personId,
      note: input.note ?? null,
      frequency: input.recurrence.frequency,
      next_date: input.entryDate,
      end_date: input.recurrence.endDate ?? null,
    });

    if (ruleError) throw new Error("Failed to set up the repeat");

    // A repeat starting today (or backdated) books straight away instead of
    // waiting for the next read.
    await applyDueRecurring([scope.id]);
    return { ok: true, recurring: true, entryId: null, jarName: null };
  }

  const { data, error } = await supabase
    .from("entries")
    .insert({
      pot_id: scope.id,
      direction: input.direction,
      amount: input.amount,
      person_id: input.personId,
      entry_date: input.entryDate,
      note: input.note ?? null,
    })
    .select("id")
    .single();

  if (error || !data) throw new Error("Failed to create entry");
  return { ok: true, recurring: false, entryId: data.id, jarName: null };
}

/**
 * Finds a repeat inside the tree this link covers. Repeats live on a jar, so the
 * same tree check every other write does applies here too.
 */
async function resolveRule(
  token: string,
  ruleId: string,
): Promise<{ rule: RecurringRule; role: ShareRole }> {
  const { resolved, tree } = await resolveScope(token, undefined);
  const supabase = getAdminClient();

  const { data } = await supabase
    .from("recurring_entries")
    .select("*")
    .eq("id", ruleId)
    .maybeSingle();

  if (!data || !tree.some((p) => p.id === data.pot_id)) throw new Error("Repeat not found");
  return { rule: toRecurringRule(data), role: resolved.link.role };
}

/**
 * Pausing leaves the rule and its history in place; nothing is booked while it's
 * paused. Resuming skips the occurrences that went by rather than backfilling
 * them -- a paused repeat means "don't take this money", so charging for it
 * retrospectively would be the wrong reading.
 */
export async function setRecurringPaused(token: string, ruleId: string, paused: boolean) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const supabase = getAdminClient();
  const today = todayISO();
  const nextDate = paused
    ? rule.next_date
    : nextOccurrenceFrom(rule.next_date, rule.frequency, today);

  if (!paused && rule.end_date && nextDate > rule.end_date) {
    throw new Error("This repeat has already reached its end date");
  }

  const { error } = await supabase
    .from("recurring_entries")
    .update({ paused, next_date: nextDate })
    .eq("id", ruleId);
  if (error) throw new Error("Failed to update the repeat");

  if (!paused) await applyDueRecurring([rule.pot_id]);
  return { ok: true };
}

/**
 * Changes the live rule. Booked rows stay as they were; the next occurrence
 * uses whatever this writes. Pass `paused` without `nextDate` to skip missed
 * dates on resume, same as setRecurringPaused.
 */
export async function updateRecurring(
  token: string,
  ruleId: string,
  input: {
    amount?: number | undefined;
    nextDate?: string | undefined;
    frequency?: RecurrenceFrequency | undefined;
    paused?: boolean | undefined;
    personId?: string | undefined;
    note?: string | null | undefined;
    endDate?: string | null | undefined;
  },
) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const { resolved } = await resolveScope(token, undefined);
  if (
    resolved.link.role === "scoped_editor" &&
    input.personId &&
    !resolved.link.allowed_person_ids.includes(input.personId)
  ) {
    throw new Error("Not allowed to change repeats for this person");
  }

  const supabase = getAdminClient();
  const today = todayISO();
  const frequency = input.frequency ?? rule.frequency;
  const paused = input.paused ?? rule.paused;
  let nextDate = input.nextDate ?? rule.next_date;
  if (input.paused === false && input.nextDate === undefined) {
    nextDate = nextOccurrenceFrom(rule.next_date, frequency, today);
  }
  const endDate = input.endDate === undefined ? rule.end_date : input.endDate;
  if (endDate && nextDate > endDate) {
    throw new Error("This repeat has already reached its end date");
  }
  if (input.amount !== undefined && input.amount <= 0) {
    throw new Error("Amount must be greater than zero");
  }

  const { error } = await supabase
    .from("recurring_entries")
    .update({
      amount: input.amount ?? rule.amount,
      next_date: nextDate,
      frequency,
      paused,
      person_id: input.personId ?? rule.person_id,
      note: input.note === undefined ? rule.note : input.note,
      end_date: endDate,
    })
    .eq("id", ruleId);
  if (error) throw new Error("Failed to update the repeat");

  if (!paused) await applyDueRecurring([rule.pot_id]);
  return { ok: true };
}

/**
 * Stops a repeat for good. Entries it already booked stay: they are payments that
 * really happened, and deleting them would rewrite the jar's history.
 */
export async function cancelRecurring(token: string, ruleId: string) {
  const { rule, role } = await resolveRule(token, ruleId);
  if (role === "viewer") throw new Error("Not allowed to change repeats");

  const supabase = getAdminClient();
  const { error } = await supabase.from("recurring_entries").delete().eq("id", rule.id);
  if (error) throw new Error("Failed to stop the repeat");
  return { ok: true };
}

export async function updateEntry(
  token: string,
  entryId: string,
  input: {
    potId?: string | undefined;
    direction?: EntryDirection | undefined;
    amount?: number | undefined;
    personId?: string | undefined;
    entryDate?: string | undefined;
    note?: string | undefined;
    recurrence?: { frequency: RecurrenceFrequency; endDate?: string | undefined } | undefined;
  },
) {
  const { resolved, scope } = await resolveScope(token, input.potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to edit entries");

  const supabase = getAdminClient();

  const { data: existing } = await supabase
    .from("entries")
    .select("*")
    .eq("id", entryId)
    .maybeSingle();
  if (!existing || existing.pot_id !== scope.id) throw new Error("Entry not found");
  if (existing.transfer_group) {
    throw new Error("Money moved between jars can't be edited -- remove it and move it again");
  }

  if (
    resolved.link.role === "scoped_editor" &&
    (!input.personId || !resolved.link.allowed_person_ids.includes(input.personId)) &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to edit this entry");
  }

  const direction = input.direction ?? existing.direction;
  const amount = input.amount ?? existing.amount;
  const personId = input.personId ?? existing.person_id;
  const entryDate = input.entryDate ?? existing.entry_date;
  const note = input.note !== undefined ? input.note : existing.note;

  let recurringEntryId = existing.recurring_entry_id;

  if (input.recurrence) {
    if (existing.recurring_entry_id) {
      throw new Error("This entry already belongs to a repeat");
    }
    if (!personId) throw new Error("A repeat needs a person");
    const nextDate = advanceDate(entryDate, input.recurrence.frequency);
    if (input.recurrence.endDate && input.recurrence.endDate < nextDate) {
      throw new Error("The end date is before the next payment");
    }
    const { data: rule, error: ruleError } = await supabase
      .from("recurring_entries")
      .insert({
        pot_id: existing.pot_id,
        direction,
        amount,
        person_id: personId,
        note: note ?? null,
        frequency: input.recurrence.frequency,
        next_date: nextDate,
        end_date: input.recurrence.endDate ?? null,
      })
      .select("id")
      .single();
    if (ruleError || !rule) throw new Error("Failed to set up the repeat");
    recurringEntryId = rule.id;
  }

  const { data, error } = await supabase
    .from("entries")
    .update({
      direction,
      amount,
      person_id: personId,
      entry_date: entryDate,
      note,
      recurring_entry_id: recurringEntryId,
    })
    .eq("id", entryId)
    .select()
    .single();

  if (error || !data) throw new Error("Failed to update entry");
  if (input.recurrence) await applyDueRecurring([existing.pot_id]);
  return data as Entry;
}

export async function deleteEntry(token: string, entryId: string, potId?: string | undefined) {
  const { resolved, scope } = await resolveScope(token, potId);
  if (resolved.link.role === "viewer") throw new Error("Not allowed to delete entries");

  const supabase = getAdminClient();

  const { data: existing } = await supabase
    .from("entries")
    .select("*")
    .eq("id", entryId)
    .maybeSingle();
  // Already gone (e.g. double-click or stale list): treat as success.
  if (!existing) return { ok: true };
  if (existing.pot_id !== scope.id) throw new Error("Entry not found");

  if (
    resolved.link.role === "scoped_editor" &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to delete this entry");
  }

  if (existing.transfer_group) {
    // Both halves of a move go together, otherwise one jar keeps money the other
    // no longer shows leaving.
    const { error: pairError } = await supabase
      .from("entries")
      .delete()
      .eq("transfer_group", existing.transfer_group);
    if (pairError) throw new Error("Failed to delete entry");
    return { ok: true };
  }

  const { error } = await supabase.from("entries").delete().eq("id", entryId);
  if (error) throw new Error("Failed to delete entry");
  return { ok: true };
}

export async function upsertPerson(
  token: string,
  input: {
    id?: string | undefined;
    name: string;
    note?: string | undefined;
    archived?: boolean | undefined;
  },
) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can manage people");

  const supabase = getAdminClient();
  const treeIds = (await loadSubtree(resolved.pot.id)).map((p) => p.id);

  if (input.id) {
    const { data: existing } = await supabase
      .from("people")
      .select("id, pot_id")
      .eq("id", input.id)
      .maybeSingle();
    if (!existing) {
      throw new Error("Person not found");
    }

    const inTree = treeIds.includes(existing.pot_id);
    if (!inTree) {
      const [{ count: entryCount }, { count: recurringCount }] = await Promise.all([
        supabase
          .from("entries")
          .select("id", { count: "exact", head: true })
          .in("pot_id", treeIds)
          .eq("person_id", input.id),
        supabase
          .from("recurring_entries")
          .select("id", { count: "exact", head: true })
          .in("pot_id", treeIds)
          .eq("person_id", input.id),
      ]);
      const isTaggedInTree = (entryCount ?? 0) > 0 || (recurringCount ?? 0) > 0;
      if (!isTaggedInTree) {
        throw new Error("Person not found");
      }

      // Check if original jar also uses this person
      const [{ count: origEntries }, { count: origRecurring }] = await Promise.all([
        supabase
          .from("entries")
          .select("id", { count: "exact", head: true })
          .eq("pot_id", existing.pot_id)
          .eq("person_id", input.id),
        supabase
          .from("recurring_entries")
          .select("id", { count: "exact", head: true })
          .eq("pot_id", existing.pot_id)
          .eq("person_id", input.id),
      ]);

      const usedInOriginal = (origEntries ?? 0) > 0 || (origRecurring ?? 0) > 0;
      if (usedInOriginal) {
        const { data: cloned, error: cloneError } = await supabase
          .from("people")
          .insert({
            pot_id: resolved.pot.id,
            name: input.name,
            note: input.note ?? null,
            archived: input.archived ?? false,
          })
          .select()
          .single();
        if (cloneError || !cloned) throw new Error("Failed to update person");

        await Promise.all([
          supabase
            .from("entries")
            .update({ person_id: cloned.id })
            .in("pot_id", treeIds)
            .eq("person_id", input.id),
          supabase
            .from("recurring_entries")
            .update({ person_id: cloned.id })
            .in("pot_id", treeIds)
            .eq("person_id", input.id),
        ]);
        return cloned as Person;
      }
    }

    const { data, error } = await supabase
      .from("people")
      .update({
        name: input.name,
        note: input.note ?? null,
        archived: input.archived ?? false,
        ...(inTree ? {} : { pot_id: resolved.pot.id }),
      })
      .eq("id", input.id)
      .select()
      .single();
    if (error || !data) throw new Error("Failed to update person");
    return data as Person;
  }

  const { data, error } = await supabase
    .from("people")
    .insert({ pot_id: resolved.pot.id, name: input.name, note: input.note ?? null })
    .select()
    .single();
  if (error || !data) throw new Error("Failed to create person");
  return data as Person;
}

export async function deletePerson(token: string, personId: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can manage people");

  const supabase = getAdminClient();
  const treeIds = (await loadSubtree(resolved.pot.id)).map((p) => p.id);
  const { data: existing } = await supabase
    .from("people")
    .select("id, pot_id")
    .eq("id", personId)
    .maybeSingle();
  if (!existing) {
    throw new Error("Person not found");
  }

  const inTree = treeIds.includes(existing.pot_id);
  if (!inTree) {
    const [{ count: entryCount }, { count: recurringCount }] = await Promise.all([
      supabase
        .from("entries")
        .select("id", { count: "exact", head: true })
        .in("pot_id", treeIds)
        .eq("person_id", personId),
      supabase
        .from("recurring_entries")
        .select("id", { count: "exact", head: true })
        .in("pot_id", treeIds)
        .eq("person_id", personId),
    ]);
    const isTaggedInTree = (entryCount ?? 0) > 0 || (recurringCount ?? 0) > 0;
    if (!isTaggedInTree) {
      throw new Error("Person not found");
    }
  }

  const { error } = await supabase.from("people").delete().eq("id", personId);
  if (error) throw new Error("Failed to remove person");
  return { ok: true };
}

export async function createShareLink(
  token: string,
  input: { label: string; role: ShareRole; allowedPersonIds?: string[] | undefined },
): Promise<{ token: string }> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can create share links");

  const supabase = getAdminClient();
  const newToken = generateToken();

  const { error } = await supabase.from("share_links").insert({
    pot_id: resolved.pot.id,
    token_hash: hashToken(newToken),
    label: input.label,
    role: input.role,
    allowed_person_ids: input.allowedPersonIds ?? [],
  });

  if (error) throw new Error("Failed to create share link");
  return { token: newToken };
}

export async function revokeShareLink(token: string, linkId: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can revoke links");

  const supabase = getAdminClient();
  const { error } = await supabase
    .from("share_links")
    .update({ revoked: true })
    .eq("id", linkId)
    .eq("pot_id", resolved.pot.id);
  if (error) throw new Error("Failed to revoke link");
}

export async function updatePotSettings(
  token: string,
  input: { potId?: string | undefined; name?: string | undefined },
) {
  const { resolved, scope } = await resolveScope(token, input.potId);
  if (resolved.link.role !== "owner") throw new Error("Only owners can change settings");

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("pots")
    .update({ name: input.name ?? scope.name })
    .eq("id", scope.id)
    .select()
    .single();

  if (error || !data) throw new Error("Failed to update pot settings");
  return toPotConfig(data);
}
