/**
 * Payload shapes for jar writes and the settings/link data the manage UI reads.
 *
 * These live in lib rather than beside the components that render them: the
 * mutations hook needs them too, and a hook reaching into component modules is
 * the wrong dependency direction.
 */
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
  repeat_amount: number | null;
  repeat_interval_days: number | null;
  repeat_start_date: string | null;
  repeat_person_id: string | null;
};

export type PotSettingsDraft = {
  name?: string;
  repeatAmount?: number | null;
  repeatIntervalDays?: number | null;
  repeatStartDate?: string | null;
  repeatPersonId?: string | null;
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
