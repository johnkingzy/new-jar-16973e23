/**
 * Payload shapes for jar writes and the settings/link data the manage UI reads.
 *
 * These live in lib rather than beside the components that render them: the
 * mutations hook needs them too, and a hook reaching into component modules is
 * the wrong dependency direction.
 */
import type { RecurrenceFrequency } from "./recurrence";
import type { ShareRole } from "./roles";

export type PersonDraft = {
  id?: string | undefined;
  name: string;
  note?: string | undefined;
  archived?: boolean | undefined;
};

export type ShareLinkSummary = {
  id: string;
  label: string | null;
  role: ShareRole;
  allowed_person_ids: string[];
  revoked: boolean;
};

export type ShareLinkDraft = {
  label: string;
  role: ShareRole;
  allowedPersonIds?: string[] | undefined;
};

export type PotSettings = {
  name: string;
  timezone?: string | undefined;
  personRequired?: boolean | undefined;
  planningEnabled?: boolean | undefined;
  periodLabel?: string | undefined;
};

export type PotSettingsDraft = {
  name?: string | undefined;
  timezone?: string | undefined;
  personRequired?: boolean | undefined;
  planningEnabled?: boolean | undefined;
  periodLabel?: string | undefined;
};

/** One jar in a nested tree, with the totals the map and tiles display. */
export type PotNode = {
  id: string;
  name: string;
  parent_pot_id: string | null;
  balance: number;
  rollup: number;
  allocated: number;
  childCount: number;
};

/** A jar the signed-in user owns that could be moved inside another jar. */
export type LinkableJar = {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
};

/** How an entry repeats, as set on the entry form. */
export type RecurrenceDraft = {
  frequency: RecurrenceFrequency;
  endDate?: string | undefined;
};

/**
 * One line in the Upcoming list: either a real future-dated entry, or the next
 * occurrence of a repeat that hasn't been booked yet.
 */
export type UpcomingItem = {
  /** Stable react key. Entry ids and rule ids can't collide across kinds. */
  key: string;
  kind: "entry" | "recurring";
  entryId: string | null;
  ruleId: string | null;
  potId: string;
  /** Set when the item belongs to a sub-jar rather than the open jar. */
  jarName: string | null;
  direction: "in" | "out";
  amount: number;
  personId: string | null;
  note: string | null;
  date: string;
  frequency: RecurrenceFrequency | null;
  /** A paused repeat: shown so it can be resumed, but not counted. */
  paused: boolean;
  isTransfer: boolean;
};

/** Settled money for a jar, both on its own and including everything nested. */
export type JarTotals = {
  in: number;
  out: number;
  balance: number;
};
