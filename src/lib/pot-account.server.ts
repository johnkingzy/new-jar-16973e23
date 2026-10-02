import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { toPotConfig, type Person, type PotConfig, type PotRow, type SavedJar } from "./pot-types";
import { ROLE_RANK, type ShareRole } from "./roles";
import { getOptionalUserId, requireUserId } from "./session.server";
import {
  generateToken,
  hashToken,
  loadSubtree,
  resolveLink,
  resolveScope,
} from "./pot-scope.server";

export async function createPot(input: {
  name: string;
  currency: string;
  currencySymbol: string;
}): Promise<{ pot: PotConfig; token: string; linkedToAccount: boolean }> {
  const supabase = supabaseAdmin;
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
  const supabase = supabaseAdmin;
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
  const supabase = supabaseAdmin;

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

async function mintOwnerToken(potId: string): Promise<string> {
  const supabase = supabaseAdmin;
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
  const supabase = supabaseAdmin;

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

  const supabase = supabaseAdmin;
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

  const supabase = supabaseAdmin;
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

  const supabase = supabaseAdmin;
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

  const supabase = supabaseAdmin;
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

  const supabase = supabaseAdmin;
  const { data, error } = await supabase
    .from("pots")
    .update({ name: input.name ?? scope.name })
    .eq("id", scope.id)
    .select()
    .single();

  if (error || !data) throw new Error("Failed to update pot settings");
  return toPotConfig(data);
}
