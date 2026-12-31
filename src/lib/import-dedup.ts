import crypto from "node:crypto";
import type { EntryDirection } from "@/db/types";

export function normalizeMerchant(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "");
}

export function normalizeAccountRef(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase() ?? "";
  return trimmed ? trimmed : null;
}

export function transactionFingerprint(input: {
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
  sameRowIndex?: number | undefined;
}): string {
  const idx = input.sameRowIndex ?? 0;
  return crypto
    .createHash("sha256")
    .update(
      [
        "txn",
        input.date,
        String(input.amountCents),
        input.direction,
        normalizeMerchant(input.merchant ?? input.note),
        idx > 0 ? `#${idx}` : "",
      ].join("|"),
    )
    .digest("hex");
}

export function storedTransactionKey(input: {
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
  accountRef?: string | null | undefined;
  sameRowIndex?: number | undefined;
}): string {
  const fingerprint = transactionFingerprint(input);
  const account = normalizeAccountRef(input.accountRef);
  return account ? `${fingerprint}|${account}` : fingerprint;
}

export function postedFollowupKey(baseKey: string): string {
  return `${baseKey}:posted`;
}

export function contentOccurrenceKey(input: {
  accountRef?: string | null | undefined;
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
}): string {
  return [
    normalizeAccountRef(input.accountRef) ?? "",
    input.date,
    String(input.amountCents),
    input.direction,
    normalizeMerchant(input.merchant ?? input.note),
  ].join("|");
}

export function takeOccurrence(
  seen: Map<string, number>,
  input: {
    accountRef?: string | null | undefined;
    date: string;
    amountCents: number;
    direction: EntryDirection;
    merchant?: string | null | undefined;
    note?: string | null | undefined;
  },
): number {
  const key = contentOccurrenceKey(input);
  const index = seen.get(key) ?? 0;
  seen.set(key, index + 1);
  return index;
}

function stripPostedFollowup(dedupKey: string): string {
  return dedupKey.endsWith(":posted") ? dedupKey.slice(0, -":posted".length) : dedupKey;
}

function isPostedFollowupKey(dedupKey: string): boolean {
  return dedupKey.endsWith(":posted");
}

function accountsCompatible(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = normalizeAccountRef(left);
  const b = normalizeAccountRef(right);
  return !a || !b || a === b;
}

function sameTransactionContent(
  left: {
    date: string;
    amountCents: number;
    direction: EntryDirection;
    merchant?: string | null | undefined;
    note?: string | null | undefined;
    accountRef?: string | null | undefined;
  },
  right: {
    date: string;
    amountCents: number;
    direction: EntryDirection;
    merchant?: string | null | undefined;
    note?: string | null | undefined;
    accountRef?: string | null | undefined;
  },
): boolean {
  return (
    left.date === right.date &&
    left.amountCents === right.amountCents &&
    left.direction === right.direction &&
    normalizeMerchant(left.merchant ?? left.note) ===
      normalizeMerchant(right.merchant ?? right.note) &&
    accountsCompatible(left.accountRef, right.accountRef)
  );
}

export type LoadedFactIdentity = {
  id: string;
  dedupKey: string;
  entryState: "pending" | "posted";
  accountRef: string | null;
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
};

function isOccurrenceZeroContentKey(fact: LoadedFactIdentity): boolean {
  const base = stripPostedFollowup(fact.dedupKey);
  if (base.startsWith("ext:")) return false;
  return isPrimaryOccurrenceKey(fact.dedupKey, { ...fact, sameRowIndex: 0 });
}

function isCrossSourcePostedFollowup(
  fact: LoadedFactIdentity,
  facts: LoadedFactIdentity[],
): boolean {
  if (fact.entryState !== "posted" || isPostedFollowupKey(fact.dedupKey)) return false;
  if (!isOccurrenceZeroContentKey(fact)) return false;
  return facts.some(
    (other) =>
      other.id !== fact.id &&
      other.entryState === "pending" &&
      isPrimaryOccurrenceKey(other.dedupKey, { ...other, sameRowIndex: 0 }) &&
      sameTransactionContent(fact, other),
  );
}

export function assignLoadedFactOccurrences(facts: LoadedFactIdentity[]): Map<string, number> {
  const followupIds = new Set(
    facts
      .filter(
        (fact) => isPostedFollowupKey(fact.dedupKey) || isCrossSourcePostedFollowup(fact, facts),
      )
      .map((fact) => fact.id),
  );
  const seen = new Map<string, number>();
  const occurrenceById = new Map<string, number>();

  for (const fact of facts) {
    if (followupIds.has(fact.id)) continue;
    occurrenceById.set(fact.id, takeOccurrence(seen, fact));
  }

  for (const fact of facts) {
    if (!followupIds.has(fact.id)) continue;
    const stripped = stripPostedFollowup(fact.dedupKey);
    const keyedSibling = facts.find(
      (other) =>
        other.id !== fact.id && other.dedupKey === stripped && occurrenceById.has(other.id),
    );
    if (keyedSibling) {
      occurrenceById.set(fact.id, occurrenceById.get(keyedSibling.id) ?? 0);
      continue;
    }
    const pendingSibling = facts.find(
      (other) =>
        other.id !== fact.id &&
        !followupIds.has(other.id) &&
        other.entryState === "pending" &&
        sameTransactionContent(fact, other) &&
        occurrenceById.has(other.id),
    );
    if (pendingSibling) {
      occurrenceById.set(fact.id, occurrenceById.get(pendingSibling.id) ?? 0);
      continue;
    }
    occurrenceById.set(fact.id, takeOccurrence(seen, fact));
  }

  return occurrenceById;
}

function legacyUploadDedupKey(input: {
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant: string;
  sameRowIndex?: number | undefined;
}): string {
  const idx = input.sameRowIndex ?? 0;
  return crypto
    .createHash("sha256")
    .update(
      [
        "upload",
        input.date,
        String(input.amountCents),
        input.direction,
        normalizeMerchant(input.merchant),
        idx > 0 ? `#${idx}` : "",
      ].join("|"),
    )
    .digest("hex");
}

function legacyIntegrationFingerprint(input: {
  accountRef?: string | null | undefined;
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
}): string {
  const key = [
    (input.accountRef ?? "").trim().toLowerCase(),
    input.direction,
    String(input.amountCents),
    input.date,
    (input.merchant ?? input.note ?? "").trim().toLowerCase().replace(/\s+/g, " "),
  ].join("|");
  return `fp:${crypto.createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
}

type DedupIdentityInput = {
  date: string;
  amountCents: number;
  direction: EntryDirection;
  merchant?: string | null | undefined;
  note?: string | null | undefined;
  accountRef?: string | null | undefined;
  sameRowIndex?: number | undefined;
};

export function dedupLookupKeys(input: DedupIdentityInput): string[] {
  const merchant = input.merchant ?? input.note ?? "";
  const sameRowIndex = input.sameRowIndex ?? 0;
  const keys = [
    transactionFingerprint(input),
    storedTransactionKey(input),
    legacyUploadDedupKey({
      date: input.date,
      amountCents: input.amountCents,
      direction: input.direction,
      merchant,
      sameRowIndex,
    }),
  ];
  if (sameRowIndex === 0) {
    keys.push(
      legacyIntegrationFingerprint({
        accountRef: input.accountRef,
        date: input.date,
        amountCents: input.amountCents,
        direction: input.direction,
        merchant: input.merchant,
        note: input.note,
      }),
      legacyIntegrationFingerprint({
        accountRef: null,
        date: input.date,
        amountCents: input.amountCents,
        direction: input.direction,
        merchant: input.merchant,
        note: input.note,
      }),
    );
  }
  return [...new Set(keys)];
}

export function isPrimaryOccurrenceKey(dedupKey: string, input: DedupIdentityInput): boolean {
  const base = stripPostedFollowup(dedupKey);
  if (base.startsWith("ext:")) return true;
  return dedupLookupKeys({ ...input, sameRowIndex: 0 }).includes(base);
}

export function sharedFingerprintFromStoredKey(dedupKey: string): string | null {
  const base = stripPostedFollowup(dedupKey);
  const split = base.lastIndexOf("|");
  if (split <= 0) return null;
  return base.slice(0, split);
}

export function registrationLookupKeys(dedupKey: string, input: DedupIdentityInput): string[] {
  const keys = isPrimaryOccurrenceKey(dedupKey, input) ? dedupLookupKeys(input) : [];
  const shared = sharedFingerprintFromStoredKey(dedupKey);
  if (shared) keys.push(shared);
  return [...new Set(keys)];
}

export type ExistingFactMatch = {
  id: string;
  status: string;
  entryState: "pending" | "posted";
  bookedEntryId: string | null;
  dedupKey: string;
  brainId: string;
  accountRef: string | null;
};

export type FactIndex = Map<string, ExistingFactMatch[]>;

export function rememberIndexedFact(
  index: FactIndex,
  fact: ExistingFactMatch,
  extraKeys: string[] = [],
): void {
  for (const key of [fact.dedupKey, ...extraKeys]) {
    const list = index.get(key) ?? [];
    if (!list.some((existing) => existing.id === fact.id)) {
      list.push(fact);
    }
    index.set(key, list);
  }
}

export function indexedFactTaken(index: FactIndex, key: string): boolean {
  return (index.get(key)?.length ?? 0) > 0;
}

export function findCompatibleFact(
  index: FactIndex,
  lookupKeys: string[],
  incomingAccountRef: string | null | undefined,
): ExistingFactMatch | null {
  const incoming = normalizeAccountRef(incomingAccountRef);
  const seen = new Set<string>();
  const candidates: ExistingFactMatch[] = [];
  let otherAccountPresent = false;

  for (const key of lookupKeys) {
    for (const fact of index.get(key) ?? []) {
      if (seen.has(fact.id)) continue;
      seen.add(fact.id);
      const existing = normalizeAccountRef(fact.accountRef);
      if (incoming && existing && incoming !== existing) {
        otherAccountPresent = true;
        continue;
      }
      candidates.push(fact);
    }
  }

  if (candidates.length === 0) return null;

  const postedFirst = (a: ExistingFactMatch, b: ExistingFactMatch) => {
    if (a.entryState === b.entryState) return 0;
    return a.entryState === "posted" ? -1 : 1;
  };
  const pick = (facts: ExistingFactMatch[], entryState: "pending" | "posted") =>
    facts.find((fact) => fact.entryState === entryState) ?? null;

  if (incoming) {
    const sameAccount = candidates.filter(
      (fact) => normalizeAccountRef(fact.accountRef) === incoming,
    );
    const samePosted = pick(sameAccount, "posted");
    if (samePosted) return samePosted;

    const accountlessPosted = otherAccountPresent
      ? null
      : pick(
          candidates.filter((fact) => !normalizeAccountRef(fact.accountRef)),
          "posted",
        );
    if (accountlessPosted) return accountlessPosted;

    const samePending = pick(sameAccount, "pending");
    if (samePending) return samePending;
    if (otherAccountPresent) return null;
  }

  const accountless = candidates
    .filter((fact) => !normalizeAccountRef(fact.accountRef))
    .sort(postedFirst);
  if (accountless[0]) return accountless[0];
  return [...candidates].sort(postedFirst)[0] ?? null;
}

export function preferPostedMatch(
  primary: ExistingFactMatch | null,
  secondary: ExistingFactMatch | null,
): ExistingFactMatch | null {
  if (secondary?.entryState === "posted" && primary?.entryState !== "posted") {
    return secondary;
  }
  return primary ?? secondary;
}

export function decideIncomingImport(input: {
  incomingPending: boolean;
  baseKey: string;
  existing: ExistingFactMatch | null;
  postedKeyTaken: boolean;
  targetBrainId: string;
}):
  | { action: "stage"; dedupKey: string }
  | { action: "upgrade"; factId: string }
  | { action: "duplicate" } {
  if (!input.existing) {
    return { action: "stage", dedupKey: input.baseKey };
  }

  const postedKey = postedFollowupKey(input.baseKey);
  const sameBrain = input.existing.brainId === input.targetBrainId;

  if (!input.incomingPending && input.existing.entryState === "pending") {
    if (input.existing.status === "pending") {
      return { action: "upgrade", factId: input.existing.id };
    }
    if (input.existing.status === "booked" || input.existing.status === "dismissed") {
      if (input.postedKeyTaken) return { action: "duplicate" };
      return {
        action: "stage",
        dedupKey: sameBrain ? postedKey : input.baseKey,
      };
    }
  }

  return { action: "duplicate" };
}
