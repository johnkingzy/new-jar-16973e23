import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import crypto from "crypto";

export type ShareRole = "viewer" | "editor" | "scoped_editor" | "owner";
export type EntryDirection = "in" | "out";

export interface PotConfig {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  repeat_amount: number | null;
  repeat_interval_days: number | null;
  repeat_start_date: string | null;
  repeat_person_id: string | null;
}

export interface Person {
  id: string;
  pot_id: string;
  name: string;
  note: string | null;
  archived: boolean;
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
  const pot: PotConfig = {
    id: potRow.id,
    name: potRow.name,
    currency: potRow.currency,
    currency_symbol: potRow.currency_symbol,
    repeat_amount: potRow.repeat_amount,
    repeat_interval_days: potRow.repeat_interval_days,
    repeat_start_date: potRow.repeat_start_date,
    repeat_person_id: potRow.repeat_person_id,
  };

  return { pot, link };
}

export async function createPot(input: {
  name: string;
  currency: string;
  currencySymbol: string;
}): Promise<{ pot: PotConfig; token: string }> {
  const supabase = getAdminClient();

  const { data: pot, error: potError } = await supabase
    .from("pots")
    .insert({
      name: input.name,
      currency: input.currency,
      currency_symbol: input.currencySymbol,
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

  return {
    pot: {
      id: pot.id,
      name: pot.name,
      currency: pot.currency,
      currency_symbol: pot.currency_symbol,
      repeat_amount: pot.repeat_amount,
      repeat_interval_days: pot.repeat_interval_days,
      repeat_start_date: pot.repeat_start_date,
      repeat_person_id: pot.repeat_person_id,
    },
    token: ownerToken,
  };
}

export async function getPotData(token: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");

  const supabase = getAdminClient();

  const [{ data: people }, { data: entries }, { data: links }] = await Promise.all([
    supabase.from("people").select("*").eq("pot_id", resolved.pot.id).order("name"),
    supabase
      .from("entries")
      .select("*")
      .eq("pot_id", resolved.pot.id)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("share_links")
      .select("id, pot_id, label, role, allowed_person_ids, revoked")
      .eq("pot_id", resolved.pot.id)
      .eq("revoked", false),
  ]);

  return {
    pot: resolved.pot,
    permission: resolved.link.role,
    allowedPersonIds: resolved.link.allowed_person_ids,
    people: (people ?? []) as Person[],
    entries: (entries ?? []) as Entry[],
    // token_hash is deliberately never returned to clients.
    links: (links ?? []) as Omit<ShareLink, "token_hash">[],
  };
}

export async function createEntry(
  token: string,
  input: {
    direction: EntryDirection;
    amount: number;
    personId: string;
    entryDate: string;
    note?: string | undefined;
  },
) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");

  const role = resolved.link.role;
  if (role === "viewer") throw new Error("Not allowed to add entries");
  if (role === "scoped_editor" && !resolved.link.allowed_person_ids.includes(input.personId)) {
    throw new Error("Not allowed to add entries for this person");
  }

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("entries")
    .insert({
      pot_id: resolved.pot.id,
      direction: input.direction,
      amount: input.amount,
      person_id: input.personId,
      entry_date: input.entryDate,
      note: input.note ?? null,
    })
    .select()
    .single();

  if (error || !data) throw new Error("Failed to create entry");
  return data as Entry;
}

export async function updateEntry(
  token: string,
  entryId: string,
  input: {
    direction?: EntryDirection | undefined;
    amount?: number | undefined;
    personId?: string | undefined;
    entryDate?: string | undefined;
    note?: string | undefined;
  },
) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role === "viewer") throw new Error("Not allowed to edit entries");

  const supabase = getAdminClient();

  const { data: existing } = await supabase.from("entries").select("*").eq("id", entryId).maybeSingle();
  if (!existing || existing.pot_id !== resolved.pot.id) throw new Error("Entry not found");

  if (
    resolved.link.role === "scoped_editor" &&
    (!input.personId || !resolved.link.allowed_person_ids.includes(input.personId)) &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to edit this entry");
  }

  const { data, error } = await supabase
    .from("entries")
    .update({
      direction: input.direction ?? existing.direction,
      amount: input.amount ?? existing.amount,
      person_id: input.personId ?? existing.person_id,
      entry_date: input.entryDate ?? existing.entry_date,
      note: input.note !== undefined ? input.note : existing.note,
    })
    .eq("id", entryId)
    .select()
    .single();

  if (error || !data) throw new Error("Failed to update entry");
  return data as Entry;
}

export async function deleteEntry(token: string, entryId: string) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role === "viewer") throw new Error("Not allowed to delete entries");

  const supabase = getAdminClient();

  const { data: existing } = await supabase.from("entries").select("*").eq("id", entryId).maybeSingle();
  // Already gone (e.g. double-click or stale list): treat as success.
  if (!existing) return { ok: true };
  if (existing.pot_id !== resolved.pot.id) throw new Error("Entry not found");

  if (
    resolved.link.role === "scoped_editor" &&
    !resolved.link.allowed_person_ids.includes(existing.person_id ?? "")
  ) {
    throw new Error("Not allowed to delete this entry");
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

  if (input.id) {
    const { data, error } = await supabase
      .from("people")
      .update({ name: input.name, note: input.note ?? null, archived: input.archived ?? false })
      .eq("id", input.id)
      .eq("pot_id", resolved.pot.id)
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
  const { error } = await supabase.from("share_links").update({ revoked: true }).eq("id", linkId).eq("pot_id", resolved.pot.id);
  if (error) throw new Error("Failed to revoke link");
}

export async function updatePotSettings(
  token: string,
  input: {
    name?: string | undefined;
    repeatAmount?: number | null | undefined;
    repeatIntervalDays?: number | null | undefined;
    repeatStartDate?: string | null | undefined;
    repeatPersonId?: string | null | undefined;
  },
) {
  const resolved = await resolveLink(token);
  if (!resolved) throw new Error("Invalid or revoked link");
  if (resolved.link.role !== "owner") throw new Error("Only owners can change settings");

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("pots")
    .update({
      name: input.name ?? resolved.pot.name,
      repeat_amount: input.repeatAmount ?? resolved.pot.repeat_amount,
      repeat_interval_days: input.repeatIntervalDays ?? resolved.pot.repeat_interval_days,
      repeat_start_date: input.repeatStartDate ?? resolved.pot.repeat_start_date,
      repeat_person_id: input.repeatPersonId ?? resolved.pot.repeat_person_id,
    })
    .eq("id", resolved.pot.id)
    .select()
    .single();

  if (error || !data) throw new Error("Failed to update pot settings");
  return {
    id: data.id,
    name: data.name,
    currency: data.currency,
    currency_symbol: data.currency_symbol,
    repeat_amount: data.repeat_amount,
    repeat_interval_days: data.repeat_interval_days,
    repeat_start_date: data.repeat_start_date,
    repeat_person_id: data.repeat_person_id,
  } as PotConfig;
}
