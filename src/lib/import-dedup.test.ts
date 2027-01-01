import { describe, expect, it } from "vitest";
import {
  assignLoadedFactOccurrences,
  decideIncomingImport,
  dedupLookupKeys,
  findCompatibleFact,
  postedFollowupKey,
  preferPostedMatch,
  registrationLookupKeys,
  rememberIndexedFact,
  storedTransactionKey,
  takeOccurrence,
  transactionFingerprint,
  type ExistingFactMatch,
  type FactIndex,
} from "./import-dedup";

const uber = {
  date: "2026-03-12",
  amountCents: 1240,
  direction: "out" as const,
  merchant: "Uber",
};

function fact(
  partial: Partial<ExistingFactMatch> & Pick<ExistingFactMatch, "id" | "dedupKey">,
): ExistingFactMatch {
  return {
    status: "pending",
    entryState: "posted",
    bookedEntryId: null,
    brainId: "brain-1",
    accountRef: null,
    ...partial,
  };
}

describe("shared import identity", () => {
  it("gives an upload and an integration import the same key for the same transaction", () => {
    const upload = transactionFingerprint({
      date: "2026-03-12",
      amountCents: 1240,
      direction: "out",
      merchant: "Uber",
    });
    const integration = transactionFingerprint({
      date: "2026-03-12",
      amountCents: 1240,
      direction: "out",
      merchant: "UBER",
      note: "card",
    });
    expect(upload).toBe(integration);
  });

  it("still finds a row stored under an older upload or integration key", () => {
    const keys = dedupLookupKeys({
      date: "2026-03-12",
      amountCents: 1240,
      direction: "out",
      merchant: "Uber",
      accountRef: "Visa-1234",
    });
    expect(keys).toContain(
      transactionFingerprint({
        date: "2026-03-12",
        amountCents: 1240,
        direction: "out",
        merchant: "Uber",
      }),
    );
    expect(keys.some((key) => key.startsWith("fp:"))).toBe(true);
    expect(keys.length).toBeGreaterThan(1);
  });

  it("stages a posted copy after the matching pending row was dismissed", () => {
    const decision = decideIncomingImport({
      incomingPending: false,
      baseKey: "txn-1",
      existing: {
        id: "fact-1",
        status: "dismissed",
        entryState: "pending",
        bookedEntryId: null,
        dedupKey: "txn-1",
        brainId: "brain-1",
        accountRef: null,
      },
      postedKeyTaken: false,
      targetBrainId: "brain-1",
    });
    expect(decision).toEqual({
      action: "stage",
      dedupKey: postedFollowupKey("txn-1"),
    });
  });

  it("keeps a dismissed posted row suppressed", () => {
    const decision = decideIncomingImport({
      incomingPending: false,
      baseKey: "txn-1",
      existing: {
        id: "fact-1",
        status: "dismissed",
        entryState: "posted",
        bookedEntryId: null,
        dedupKey: "txn-1",
        brainId: "brain-1",
        accountRef: null,
      },
      postedKeyTaken: false,
      targetBrainId: "brain-1",
    });
    expect(decision).toEqual({ action: "duplicate" });
  });

  it("keeps a second identical statement row when the first copy already exists", () => {
    const index: FactIndex = new Map();
    const first = fact({
      id: "fact-1",
      dedupKey: storedTransactionKey(uber),
    });
    rememberIndexedFact(index, first, registrationLookupKeys(first.dedupKey, uber));

    const secondKeys = [
      storedTransactionKey({ ...uber, sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, secondKeys, null)).toBeNull();
  });

  it("still treats a reimported second copy as the same row", () => {
    const index: FactIndex = new Map();
    const second = fact({
      id: "fact-2",
      dedupKey: storedTransactionKey({ ...uber, sameRowIndex: 1 }),
    });
    rememberIndexedFact(index, second, registrationLookupKeys(second.dedupKey, uber));

    const secondKeys = [
      storedTransactionKey({ ...uber, sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, secondKeys, null)?.id).toBe("fact-2");
  });

  it("gives Visa and Amex charges different stored keys", () => {
    expect(storedTransactionKey({ ...uber, accountRef: "Visa-1234" })).not.toBe(
      storedTransactionKey({ ...uber, accountRef: "Amex-9999" }),
    );
  });

  it("lets an upload with no account match a Visa charge", () => {
    const index: FactIndex = new Map();
    const visa = fact({
      id: "visa-1",
      dedupKey: storedTransactionKey({ ...uber, accountRef: "Visa-1234" }),
      accountRef: "Visa-1234",
    });
    rememberIndexedFact(
      index,
      visa,
      registrationLookupKeys(visa.dedupKey, { ...uber, accountRef: "Visa-1234" }),
    );

    const uploadKeys = [storedTransactionKey(uber), ...dedupLookupKeys(uber)];
    expect(findCompatibleFact(index, uploadKeys, null)?.id).toBe("visa-1");
  });

  it("does not treat a Visa charge as the same row as an Amex charge", () => {
    const index: FactIndex = new Map();
    const visa = fact({
      id: "visa-1",
      dedupKey: storedTransactionKey({ ...uber, accountRef: "Visa-1234" }),
      accountRef: "Visa-1234",
    });
    rememberIndexedFact(
      index,
      visa,
      registrationLookupKeys(visa.dedupKey, { ...uber, accountRef: "Visa-1234" }),
    );

    const amexKeys = [
      storedTransactionKey({ ...uber, accountRef: "Amex-9999" }),
      ...dedupLookupKeys({ ...uber, accountRef: "Amex-9999" }),
    ];
    expect(findCompatibleFact(index, amexKeys, "Amex-9999")).toBeNull();
  });

  it("does not let an Amex charge claim an upload after Visa already exists", () => {
    const index: FactIndex = new Map();
    const upload = fact({
      id: "upload-1",
      dedupKey: storedTransactionKey(uber),
    });
    const visa = fact({
      id: "visa-1",
      dedupKey: storedTransactionKey({ ...uber, accountRef: "Visa-1234" }),
      accountRef: "Visa-1234",
    });
    rememberIndexedFact(index, upload, registrationLookupKeys(upload.dedupKey, uber));
    rememberIndexedFact(
      index,
      visa,
      registrationLookupKeys(visa.dedupKey, { ...uber, accountRef: "Visa-1234" }),
    );

    const amexKeys = [
      storedTransactionKey({ ...uber, accountRef: "Amex-9999" }),
      ...dedupLookupKeys({ ...uber, accountRef: "Amex-9999" }),
    ];
    expect(findCompatibleFact(index, amexKeys, "Amex-9999")).toBeNull();
  });

  it("lets a later upload find the second copy of a Visa charge", () => {
    const index: FactIndex = new Map();
    const visa = fact({
      id: "visa-2",
      dedupKey: storedTransactionKey({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
      accountRef: "Visa-1234",
    });
    rememberIndexedFact(
      index,
      visa,
      registrationLookupKeys(visa.dedupKey, { ...uber, accountRef: "Visa-1234" }),
    );

    const uploadKeys = [
      storedTransactionKey({ ...uber, sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, uploadKeys, null)?.id).toBe("visa-2");
  });

  it("does not stage a second posted copy after an upload already posted the same charge", () => {
    const index: FactIndex = new Map();
    const pendingKey = storedTransactionKey({ ...uber, accountRef: "Visa-1234" });
    const pending = fact({
      id: "int-pending",
      status: "booked",
      entryState: "pending",
      bookedEntryId: "entry-1",
      dedupKey: pendingKey,
      accountRef: "Visa-1234",
    });
    rememberIndexedFact(
      index,
      pending,
      registrationLookupKeys(pending.dedupKey, { ...uber, accountRef: "Visa-1234" }),
    );

    const uploadKey = storedTransactionKey(uber);
    const uploadMatch = findCompatibleFact(index, [uploadKey, ...dedupLookupKeys(uber)], null);
    const uploadDecision = decideIncomingImport({
      incomingPending: false,
      baseKey: uploadKey,
      existing: uploadMatch,
      postedKeyTaken: false,
      targetBrainId: "brain-1",
    });
    expect(uploadMatch?.id).toBe("int-pending");
    expect(uploadDecision).toEqual({
      action: "stage",
      dedupKey: postedFollowupKey(uploadKey),
    });

    const uploadPosted = fact({
      id: "upload-posted",
      dedupKey: postedFollowupKey(uploadKey),
    });
    rememberIndexedFact(index, uploadPosted, registrationLookupKeys(uploadPosted.dedupKey, uber));

    const visaKeys = [pendingKey, ...dedupLookupKeys({ ...uber, accountRef: "Visa-1234" })];
    const visaMatch = findCompatibleFact(index, visaKeys, "Visa-1234");
    const visaDecision = decideIncomingImport({
      incomingPending: false,
      baseKey: pendingKey,
      existing: visaMatch,
      postedKeyTaken: false,
      targetBrainId: "brain-1",
    });
    expect(visaMatch?.id).toBe("upload-posted");
    expect(visaDecision).toEqual({ action: "duplicate" });
  });

  it("lets a later upload find the second identical row stored under a different external id", () => {
    const index: FactIndex = new Map();
    const first = fact({
      id: "ext:txn-1",
      dedupKey: "ext:txn-1",
      accountRef: "Visa-1234",
    });
    const second = fact({
      id: "ext:txn-2",
      dedupKey: "ext:txn-2",
      accountRef: "Visa-1234",
    });
    const seen = new Map<string, number>();
    const firstIdentity = { ...uber, accountRef: "Visa-1234" };
    const secondIdentity = { ...uber, accountRef: "Visa-1234" };
    rememberIndexedFact(
      index,
      first,
      registrationLookupKeys(first.dedupKey, {
        ...firstIdentity,
        sameRowIndex: takeOccurrence(seen, firstIdentity),
      }),
    );
    rememberIndexedFact(
      index,
      second,
      registrationLookupKeys(second.dedupKey, {
        ...secondIdentity,
        sameRowIndex: takeOccurrence(seen, secondIdentity),
      }),
    );

    const uploadKeys = [
      storedTransactionKey({ ...uber, sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, uploadKeys, null)?.id).toBe("ext:txn-2");
  });

  it("keeps a second identical charge after a posted follow-up is reloaded", () => {
    const pendingKey = storedTransactionKey({ ...uber, accountRef: "Visa-1234" });
    const pending = fact({
      id: "int-pending",
      status: "booked",
      entryState: "pending",
      bookedEntryId: "entry-1",
      dedupKey: pendingKey,
      accountRef: "Visa-1234",
    });
    const followup = fact({
      id: "upload-posted",
      status: "booked",
      entryState: "posted",
      bookedEntryId: "entry-2",
      dedupKey: postedFollowupKey(storedTransactionKey(uber)),
      accountRef: "Visa-1234",
    });

    const load = (rows: ExistingFactMatch[]) => {
      const index: FactIndex = new Map();
      const occurrences = assignLoadedFactOccurrences(
        rows.map((row) => ({
          id: row.id,
          dedupKey: row.dedupKey,
          entryState: row.entryState,
          accountRef: row.accountRef,
          ...uber,
        })),
      );
      for (const row of rows) {
        rememberIndexedFact(
          index,
          row,
          registrationLookupKeys(row.dedupKey, {
            ...uber,
            accountRef: row.accountRef,
            sameRowIndex: occurrences.get(row.id) ?? 0,
          }),
        );
      }
      return index;
    };

    const secondKeys = [
      storedTransactionKey({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(load([pending, followup]), secondKeys, "Visa-1234")).toBeNull();
    expect(findCompatibleFact(load([followup, pending]), secondKeys, "Visa-1234")).toBeNull();
  });

  it("keeps a second identical upload after an accountless posted follow-up is reloaded", () => {
    const pending = fact({
      id: "upload-pending",
      status: "booked",
      entryState: "pending",
      bookedEntryId: "entry-1",
      dedupKey: storedTransactionKey(uber),
    });
    const followup = fact({
      id: "upload-posted",
      status: "booked",
      entryState: "posted",
      bookedEntryId: "entry-2",
      dedupKey: postedFollowupKey(storedTransactionKey(uber)),
    });
    const index: FactIndex = new Map();
    const occurrences = assignLoadedFactOccurrences(
      [pending, followup].map((row) => ({
        id: row.id,
        dedupKey: row.dedupKey,
        entryState: row.entryState,
        accountRef: row.accountRef,
        ...uber,
      })),
    );
    for (const row of [pending, followup]) {
      rememberIndexedFact(
        index,
        row,
        registrationLookupKeys(row.dedupKey, {
          ...uber,
          sameRowIndex: occurrences.get(row.id) ?? 0,
        }),
      );
    }

    const secondKeys = [
      storedTransactionKey({ ...uber, sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, secondKeys, null)).toBeNull();
  });

  it("keeps a second identical charge after an external-id posted follow-up is reloaded", () => {
    const pending = fact({
      id: "ext-pending",
      status: "booked",
      entryState: "pending",
      bookedEntryId: "entry-1",
      dedupKey: "ext:A",
      accountRef: "Visa-1234",
    });
    const followup = fact({
      id: "ext-posted",
      status: "booked",
      entryState: "posted",
      bookedEntryId: "entry-2",
      dedupKey: postedFollowupKey("ext:A"),
      accountRef: "Visa-1234",
    });
    const index: FactIndex = new Map();
    const occurrences = assignLoadedFactOccurrences(
      [followup, pending].map((row) => ({
        id: row.id,
        dedupKey: row.dedupKey,
        entryState: row.entryState,
        accountRef: row.accountRef,
        ...uber,
      })),
    );
    for (const row of [followup, pending]) {
      rememberIndexedFact(
        index,
        row,
        registrationLookupKeys(row.dedupKey, {
          ...uber,
          accountRef: row.accountRef,
          sameRowIndex: occurrences.get(row.id) ?? 0,
        }),
      );
    }

    const secondKeys = [
      storedTransactionKey({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, secondKeys, "Visa-1234")).toBeNull();

    const uploadKey = storedTransactionKey(uber);
    const firstMatch = findCompatibleFact(index, [uploadKey, ...dedupLookupKeys(uber)], null);
    expect(firstMatch?.id).toBe("ext-posted");
    expect(
      decideIncomingImport({
        incomingPending: false,
        baseKey: uploadKey,
        existing: firstMatch,
        postedKeyTaken: Boolean(index.get(postedFollowupKey(uploadKey))?.length),
        targetBrainId: "brain-1",
      }),
    ).toEqual({ action: "duplicate" });
  });

  it("still finds a later identical posted charge when an earlier copy is pending", () => {
    const first = fact({
      id: "ext:txn-1",
      status: "booked",
      entryState: "pending",
      bookedEntryId: "entry-1",
      dedupKey: "ext:txn-1",
      accountRef: "Visa-1234",
    });
    const second = fact({
      id: "ext:txn-2",
      dedupKey: "ext:txn-2",
      accountRef: "Visa-1234",
    });
    const index: FactIndex = new Map();
    const occurrences = assignLoadedFactOccurrences(
      [first, second].map((row) => ({
        id: row.id,
        dedupKey: row.dedupKey,
        entryState: row.entryState,
        accountRef: row.accountRef,
        ...uber,
      })),
    );
    for (const row of [first, second]) {
      rememberIndexedFact(
        index,
        row,
        registrationLookupKeys(row.dedupKey, {
          ...uber,
          accountRef: row.accountRef,
          sameRowIndex: occurrences.get(row.id) ?? 0,
        }),
      );
    }

    const secondKeys = [
      storedTransactionKey({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
      ...dedupLookupKeys({ ...uber, accountRef: "Visa-1234", sameRowIndex: 1 }),
    ];
    expect(findCompatibleFact(index, secondKeys, "Visa-1234")?.id).toBe("ext:txn-2");
  });

  it("prefers an upload posted copy over the pending bank row with the same external id", () => {
    const pending = fact({
      id: "ext-pending",
      status: "booked",
      entryState: "pending",
      bookedEntryId: "entry-1",
      dedupKey: "ext:A",
      accountRef: "Visa-1234",
    });
    const uploadPosted = fact({
      id: "upload-posted",
      dedupKey: postedFollowupKey(storedTransactionKey(uber)),
    });
    expect(preferPostedMatch(pending, uploadPosted)?.id).toBe("upload-posted");
    expect(
      decideIncomingImport({
        incomingPending: false,
        baseKey: "ext:A",
        existing: preferPostedMatch(pending, uploadPosted),
        postedKeyTaken: false,
        targetBrainId: "brain-1",
      }),
    ).toEqual({ action: "duplicate" });
  });
});
