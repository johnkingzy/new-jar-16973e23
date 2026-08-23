import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createPot as createPotServer,
  getPotData as getPotDataServer,
  createEntry as createEntryServer,
  updateEntry as updateEntryServer,
  deleteEntry as deleteEntryServer,
  upsertPerson as upsertPersonServer,
  createShareLink as createShareLinkServer,
  revokeShareLink as revokeShareLinkServer,
  updatePotSettings as updatePotSettingsServer,
  claimJar as claimJarServer,
  listMyJars as listMyJarsServer,
  previewJar as previewJarServer,
} from "./pots.server";

const createPotSchema = z.object({
  name: z.string().min(1).max(100),
  currency: z.string().min(1).max(3),
  currencySymbol: z.string().min(1).max(5),
});

export const createPot = createServerFn({ method: "POST" })
  .inputValidator((data) => createPotSchema.parse(data))
  .handler(async ({ data }) => createPotServer(data));

const tokenSchema = z.object({ token: z.string().min(1) });

export const getPotData = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenSchema.parse(data))
  .handler(async ({ data }) => getPotDataServer(data.token));

const createEntrySchema = z.object({
  token: z.string().min(1),
  direction: z.enum(["in", "out"]),
  amount: z.number().int().positive(),
  personId: z.string().uuid(),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(200).optional(),
});

export const createEntry = createServerFn({ method: "POST" })
  .inputValidator((data) => createEntrySchema.parse(data))
  .handler(async ({ data }) =>
    createEntryServer(data.token, {
      direction: data.direction,
      amount: data.amount,
      personId: data.personId,
      entryDate: data.entryDate,
      note: data.note,
    }),
  );

const updateEntrySchema = z.object({
  token: z.string().min(1),
  entryId: z.string().uuid(),
  direction: z.enum(["in", "out"]).optional(),
  amount: z.number().int().positive().optional(),
  personId: z.string().uuid().optional(),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().max(200).optional(),
});

export const updateEntry = createServerFn({ method: "POST" })
  .inputValidator((data) => updateEntrySchema.parse(data))
  .handler(async ({ data }) =>
    updateEntryServer(data.token, data.entryId, {
      direction: data.direction,
      amount: data.amount,
      personId: data.personId,
      entryDate: data.entryDate,
      note: data.note,
    }),
  );

const deleteEntrySchema = z.object({
  token: z.string().min(1),
  entryId: z.string().uuid(),
});

export const deleteEntry = createServerFn({ method: "POST" })
  .inputValidator((data) => deleteEntrySchema.parse(data))
  .handler(async ({ data }) => deleteEntryServer(data.token, data.entryId));

const upsertPersonSchema = z.object({
  token: z.string().min(1),
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(100),
  note: z.string().max(200).optional(),
  archived: z.boolean().optional(),
});

export const upsertPerson = createServerFn({ method: "POST" })
  .inputValidator((data) => upsertPersonSchema.parse(data))
  .handler(async ({ data }) =>
    upsertPersonServer(data.token, {
      id: data.id,
      name: data.name,
      note: data.note,
      archived: data.archived,
    }),
  );

const createShareLinkSchema = z.object({
  token: z.string().min(1),
  label: z.string().min(1).max(100),
  role: z.enum(["viewer", "editor", "scoped_editor", "owner"]),
  allowedPersonIds: z.array(z.string().uuid()).optional(),
});

export const createShareLink = createServerFn({ method: "POST" })
  .inputValidator((data) => createShareLinkSchema.parse(data))
  .handler(async ({ data }) =>
    createShareLinkServer(data.token, {
      label: data.label,
      role: data.role,
      allowedPersonIds: data.allowedPersonIds,
    }),
  );

const revokeShareLinkSchema = z.object({
  token: z.string().min(1),
  linkId: z.string().uuid(),
});

export const revokeShareLink = createServerFn({ method: "POST" })
  .inputValidator((data) => revokeShareLinkSchema.parse(data))
  .handler(async ({ data }) => revokeShareLinkServer(data.token, data.linkId));

const updatePotSettingsSchema = z.object({
  token: z.string().min(1),
  name: z.string().min(1).max(100).optional(),
  repeatAmount: z.number().int().positive().nullable().optional(),
  repeatIntervalDays: z.number().int().positive().nullable().optional(),
  repeatStartDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  repeatPersonId: z.string().uuid().nullable().optional(),
});

export const updatePotSettings = createServerFn({ method: "POST" })
  .inputValidator((data) => updatePotSettingsSchema.parse(data))
  .handler(async ({ data }) =>
    updatePotSettingsServer(data.token, {
      name: data.name,
      repeatAmount: data.repeatAmount,
      repeatIntervalDays: data.repeatIntervalDays,
      repeatStartDate: data.repeatStartDate,
      repeatPersonId: data.repeatPersonId,
    }),
  );

export const claimJar = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenSchema.parse(data))
  .handler(async ({ data }) => claimJarServer(data.token));

/** Names a stashed jar so we can ask about it by name before claiming it. */
export const previewJar = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenSchema.parse(data))
  .handler(async ({ data }) => previewJarServer(data.token));

export const listMyJars = createServerFn({ method: "POST" }).handler(async () =>
  listMyJarsServer(),
);
