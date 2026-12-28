import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createPot as createPotServer,
  getPotData as getPotDataServer,
  createEntry as createEntryServer,
  updateEntry as updateEntryServer,
  deleteEntry as deleteEntryServer,
  upsertPerson as upsertPersonServer,
  deletePerson as deletePersonServer,
  createShareLink as createShareLinkServer,
  revokeShareLink as revokeShareLinkServer,
  updatePotSettings as updatePotSettingsServer,
  claimJar as claimJarServer,
  listMyJars as listMyJarsServer,
  previewJar as previewJarServer,
  createSubJar as createSubJarServer,
  linkSubJar as linkSubJarServer,
  listLinkableJars as listLinkableJarsServer,
  unlinkSubJar as unlinkSubJarServer,
  renameSubJar as renameSubJarServer,
  deleteSubJar as deleteSubJarServer,
  allocateToSubJar as allocateToSubJarServer,
  setRecurringPaused as setRecurringPausedServer,
  cancelRecurring as cancelRecurringServer,
  updateRecurring as updateRecurringServer,
  listDeletedItems as listDeletedItemsServer,
  restoreDeleteGroup as restoreDeleteGroupServer,
  listAuditLog as listAuditLogServer,
} from "./pots.server";
import { RECURRENCE_FREQUENCIES } from "./recurrence";

const optionalPotId = z.string().uuid().optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const createPotSchema = z.object({
  name: z.string().min(1).max(100),
  currency: z.string().min(1).max(3),
  currencySymbol: z.string().min(1).max(5),
  timezone: z.string().min(1).max(64).optional(),
  personRequired: z.boolean().optional(),
  presetId: z.string().min(1).max(60).optional(),
});

export const createPot = createServerFn({ method: "POST" })
  .inputValidator((data) => createPotSchema.parse(data))
  .handler(async ({ data }) => createPotServer(data));

const tokenSchema = z.object({ token: z.string().min(1) });

const potDataSchema = z.object({ token: z.string().min(1), potId: optionalPotId });

export const getPotData = createServerFn({ method: "POST" })
  .inputValidator((data) => potDataSchema.parse(data))
  .handler(async ({ data }) => getPotDataServer(data.token, data.potId));

const createSubJarSchema = z.object({
  token: z.string().min(1),
  parentPotId: optionalPotId,
  name: z.string().min(1).max(100),
  currency: z.string().min(1).max(3).optional(),
  currencySymbol: z.string().min(1).max(5).optional(),
});

export const createSubJar = createServerFn({ method: "POST" })
  .inputValidator((data) => createSubJarSchema.parse(data))
  .handler(async ({ data }) =>
    createSubJarServer(data.token, {
      parentPotId: data.parentPotId,
      name: data.name,
      currency: data.currency,
      currencySymbol: data.currencySymbol,
    }),
  );

const linkSubJarSchema = z.object({
  token: z.string().min(1),
  parentPotId: optionalPotId,
  childPotId: z.string().uuid(),
});

export const linkSubJar = createServerFn({ method: "POST" })
  .inputValidator((data) => linkSubJarSchema.parse(data))
  .handler(async ({ data }) => linkSubJarServer(data.token, data.parentPotId, data.childPotId));

export const listLinkableJars = createServerFn({ method: "POST" })
  .inputValidator((data) => potDataSchema.parse(data))
  .handler(async ({ data }) => listLinkableJarsServer(data.token, data.potId));

const unlinkSubJarSchema = z.object({ token: z.string().min(1), potId: z.string().uuid() });

export const unlinkSubJar = createServerFn({ method: "POST" })
  .inputValidator((data) => unlinkSubJarSchema.parse(data))
  .handler(async ({ data }) => unlinkSubJarServer(data.token, data.potId));

const renameSubJarSchema = z.object({
  token: z.string().min(1),
  potId: z.string().uuid(),
  name: z.string().min(1).max(100),
});

export const renameSubJar = createServerFn({ method: "POST" })
  .inputValidator((data) => renameSubJarSchema.parse(data))
  .handler(async ({ data }) => renameSubJarServer(data.token, data.potId, data.name));

const deleteSubJarSchema = z.object({ token: z.string().min(1), potId: z.string().uuid() });

export const deleteSubJar = createServerFn({ method: "POST" })
  .inputValidator((data) => deleteSubJarSchema.parse(data))
  .handler(async ({ data }) => deleteSubJarServer(data.token, data.potId));

const allocateSchema = z
  .object({
    token: z.string().min(1),
    fromPotId: optionalPotId,
    toPotId: z.string().uuid().optional(),
    newSubJarName: z.string().min(1).max(100).optional(),
    direction: z.enum(["in", "out"]).optional(),
    amount: z.number().int().positive(),
    entryDate: isoDate,
    note: z.string().max(200).optional(),
  })
  .refine((data) => Boolean(data.toPotId) || Boolean(data.newSubJarName), {
    message: "Pick a jar or start a new one",
  });

export const allocateToSubJar = createServerFn({ method: "POST" })
  .inputValidator((data) => allocateSchema.parse(data))
  .handler(async ({ data }) =>
    allocateToSubJarServer(data.token, {
      fromPotId: data.fromPotId,
      toPotId: data.toPotId,
      newSubJarName: data.newSubJarName,
      direction: data.direction,
      amount: data.amount,
      entryDate: data.entryDate,
      note: data.note,
    }),
  );

const createEntrySchema = z.object({
  token: z.string().min(1),
  potId: optionalPotId,
  direction: z.enum(["in", "out"]),
  amount: z.number().int().positive(),
  personId: z.string().uuid().nullable().optional(),
  entryDate: isoDate,
  note: z.string().max(200).optional(),
  recurrence: z
    .object({
      frequency: z.enum(RECURRENCE_FREQUENCIES),
      endDate: isoDate.optional(),
    })
    .optional(),
});

export const createEntry = createServerFn({ method: "POST" })
  .inputValidator((data) => createEntrySchema.parse(data))
  .handler(async ({ data }) =>
    createEntryServer(data.token, {
      potId: data.potId,
      direction: data.direction,
      amount: data.amount,
      personId: data.personId,
      entryDate: data.entryDate,
      note: data.note,
      recurrence: data.recurrence,
    }),
  );

const recurringPauseSchema = z.object({
  token: z.string().min(1),
  ruleId: z.string().uuid(),
  paused: z.boolean(),
});

export const setRecurringPaused = createServerFn({ method: "POST" })
  .inputValidator((data) => recurringPauseSchema.parse(data))
  .handler(async ({ data }) => setRecurringPausedServer(data.token, data.ruleId, data.paused));

const recurringIdSchema = z.object({ token: z.string().min(1), ruleId: z.string().uuid() });

export const cancelRecurring = createServerFn({ method: "POST" })
  .inputValidator((data) => recurringIdSchema.parse(data))
  .handler(async ({ data }) => cancelRecurringServer(data.token, data.ruleId));

const updateRecurringSchema = z.object({
  token: z.string().min(1),
  ruleId: z.string().uuid(),
  amount: z.number().int().positive().optional(),
  nextDate: isoDate.optional(),
  frequency: z.enum(RECURRENCE_FREQUENCIES).optional(),
  paused: z.boolean().optional(),
  personId: z.string().uuid().nullable().optional(),
  note: z.string().max(200).nullable().optional(),
  endDate: isoDate.nullable().optional(),
});

export const updateRecurring = createServerFn({ method: "POST" })
  .inputValidator((data) => updateRecurringSchema.parse(data))
  .handler(async ({ data }) =>
    updateRecurringServer(data.token, data.ruleId, {
      amount: data.amount,
      nextDate: data.nextDate,
      frequency: data.frequency,
      paused: data.paused,
      personId: data.personId,
      note: data.note,
      endDate: data.endDate,
    }),
  );

const updateEntrySchema = z.object({
  token: z.string().min(1),
  potId: optionalPotId,
  entryId: z.string().uuid(),
  direction: z.enum(["in", "out"]).optional(),
  amount: z.number().int().positive().optional(),
  personId: z.string().uuid().nullable().optional(),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().max(200).optional(),
  recurrence: z
    .object({
      frequency: z.enum(RECURRENCE_FREQUENCIES),
      endDate: isoDate.optional(),
    })
    .optional(),
});

export const updateEntry = createServerFn({ method: "POST" })
  .inputValidator((data) => updateEntrySchema.parse(data))
  .handler(async ({ data }) =>
    updateEntryServer(data.token, data.entryId, {
      potId: data.potId,
      direction: data.direction,
      amount: data.amount,
      personId: data.personId,
      entryDate: data.entryDate,
      note: data.note,
      recurrence: data.recurrence,
    }),
  );

const deleteEntrySchema = z.object({
  token: z.string().min(1),
  potId: optionalPotId,
  entryId: z.string().uuid(),
});

export const deleteEntry = createServerFn({ method: "POST" })
  .inputValidator((data) => deleteEntrySchema.parse(data))
  .handler(async ({ data }) => deleteEntryServer(data.token, data.entryId, data.potId));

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

const deletePersonSchema = z.object({
  token: z.string().min(1),
  personId: z.string().uuid(),
});

export const deletePerson = createServerFn({ method: "POST" })
  .inputValidator((data) => deletePersonSchema.parse(data))
  .handler(async ({ data }) => deletePersonServer(data.token, data.personId));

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
  potId: optionalPotId,
  name: z.string().min(1).max(100).optional(),
  timezone: z.string().min(1).max(64).optional(),
  personRequired: z.boolean().optional(),
  planningEnabled: z.boolean().optional(),
  periodLabel: z.string().min(1).max(40).optional(),
});

export const updatePotSettings = createServerFn({ method: "POST" })
  .inputValidator((data) => updatePotSettingsSchema.parse(data))
  .handler(async ({ data }) =>
    updatePotSettingsServer(data.token, {
      potId: data.potId,
      name: data.name,
      timezone: data.timezone,
      personRequired: data.personRequired,
      planningEnabled: data.planningEnabled,
      periodLabel: data.periodLabel,
    }),
  );

export const listDeletedItems = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenSchema.parse(data))
  .handler(async ({ data }) => listDeletedItemsServer(data.token));

const restoreDeleteGroupSchema = z.object({
  token: z.string().min(1),
  deleteGroup: z.string().min(1),
});

export const restoreDeleteGroup = createServerFn({ method: "POST" })
  .inputValidator((data) => restoreDeleteGroupSchema.parse(data))
  .handler(async ({ data }) => restoreDeleteGroupServer(data.token, data.deleteGroup));

const listAuditLogSchema = z.object({
  token: z.string().min(1),
  limit: z.number().int().min(1).max(200).optional(),
  entity: z.string().min(1).max(40).optional(),
});

export const listAuditLog = createServerFn({ method: "POST" })
  .inputValidator((data) => listAuditLogSchema.parse(data))
  .handler(async ({ data }) =>
    listAuditLogServer(data.token, { limit: data.limit, entity: data.entity }),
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
