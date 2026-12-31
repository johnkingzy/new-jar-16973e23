import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  allocateFundingPeriod as allocateFundingPeriodServer,
  closeFundingPeriod as closeFundingPeriodServer,
  completePlanningSetup as completePlanningSetupServer,
  createFundingPeriod as createFundingPeriodServer,
  deleteDueItem as deleteDueItemServer,
  fillPeriodFromPlans as fillPeriodFromPlansServer,
  getPlanningData as getPlanningDataServer,
  matchPendingToPosted as matchPendingToPostedServer,
  recordBorrow as recordBorrowServer,
  recordCut as recordCutServer,
  recordRestore as recordRestoreServer,
  setEntryState as setEntryStateServer,
  upsertDueItem as upsertDueItemServer,
  upsertPotPlan as upsertPotPlanServer,
} from "./planning.server";
import { applyPresetToJar as applyPresetToJarServer } from "./presets.server";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const carryRuleSchema = z.enum(["add_on_top", "carry_none", "refill_up_to"]);
const cadenceSchema = z.enum([
  "weekly",
  "fortnightly",
  "twice_monthly",
  "monthly",
  "custom",
  "irregular",
]);
const openPeriodStatusSchema = z.enum(["planned", "received"]);

export const getPlanningData = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodId: z.string().uuid().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => getPlanningDataServer(data.token, data.periodId));

export const upsertPotPlan = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        potId: z.string().uuid(),
        plannedCents: z.number().int().min(0),
        carryRule: carryRuleSchema.optional(),
        carryCapCents: z.number().int().min(0).nullable().optional(),
        fillPriority: z.number().int().min(0).max(10000).optional(),
        countPending: z.boolean().optional(),
        dueItemsEnabled: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => upsertPotPlanServer(data.token, data));

export const createFundingPeriod = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodDate: isoDate,
        expectedCents: z.number().int().min(0),
        actualCents: z.number().int().min(0).nullable().optional(),
        cadence: cadenceSchema.optional(),
        label: z.string().max(60).nullable().optional(),
        status: openPeriodStatusSchema.optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => createFundingPeriodServer(data.token, data));

export const completePlanningSetup = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodLabel: z.string().min(1).max(40),
        periodDate: isoDate.optional(),
        expectedCents: z.number().int().min(0),
        cadence: cadenceSchema,
        plans: z.array(
          z.object({
            potId: z.string().uuid(),
            plannedCents: z.number().int().min(0),
            carryRule: carryRuleSchema,
            fillPriority: z.number().int().min(0).max(10000),
          }),
        ),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    completePlanningSetupServer(data.token, {
      periodLabel: data.periodLabel,
      periodDate: data.periodDate,
      expectedCents: data.expectedCents,
      cadence: data.cadence,
      plans: data.plans,
    }),
  );

export const allocateFundingPeriod = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodId: z.string().uuid(),
        actualCents: z.number().int().min(0).nullable().optional(),
        status: openPeriodStatusSchema.optional(),
        lines: z.array(
          z.object({
            potId: z.string().uuid(),
            plannedCents: z.number().int().min(0),
            allocatedCents: z.number().int().min(0),
            carriedInCents: z.number().int().optional(),
            reason: z.string().max(200).nullable().optional(),
          }),
        ),
      })
      .parse(data),
  )
  .handler(async ({ data }) => allocateFundingPeriodServer(data.token, data));

export const fillPeriodFromPlans = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => fillPeriodFromPlansServer(data.token, data.periodId));

export const closeFundingPeriod = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodId: z.string().uuid(),
        openNext: z.boolean().optional(),
        nextPeriodDate: isoDate.optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    closeFundingPeriodServer(data.token, data.periodId, {
      openNext: data.openNext,
      nextPeriodDate: data.nextPeriodDate,
    }),
  );

export const recordCut = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodId: z.string().uuid(),
        potId: z.string().uuid(),
        newAllocatedCents: z.number().int().min(0),
        reason: z.string().max(200).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => recordCutServer(data.token, data));

export const recordBorrow = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        periodId: z.string().uuid(),
        fromPotId: z.string().uuid(),
        toPotId: z.string().uuid(),
        amountCents: z.number().int().positive(),
        restoreBy: isoDate.nullable().optional(),
        reason: z.string().max(200).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => recordBorrowServer(data.token, data));

export const recordRestore = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        borrowAdjustmentId: z.string().uuid(),
        periodId: z.string().uuid(),
        fromPotId: z.string().uuid().optional(),
        reason: z.string().max(200).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => recordRestoreServer(data.token, data));

export const setEntryState = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        entryId: z.string().uuid(),
        state: z.enum(["pending", "posted", "void"]),
        accountRef: z.string().max(80).nullable().optional(),
        externalId: z.string().max(120).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => setEntryStateServer(data.token, data));

export const matchPendingToPosted = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        pendingEntryId: z.string().uuid(),
        postedEntryId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => matchPendingToPostedServer(data.token, data));

export const upsertDueItem = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        id: z.string().uuid().optional(),
        potId: z.string().uuid(),
        kind: z.enum(["statement", "bill", "invoice", "other"]).optional(),
        label: z.string().min(1).max(120),
        accountRef: z.string().max(80).nullable().optional(),
        closeDate: isoDate.nullable().optional(),
        dueDate: isoDate,
        dueCents: z.number().int().min(0),
        minimumCents: z.number().int().min(0).nullable().optional(),
        paidCents: z.number().int().min(0).optional(),
        status: z.enum(["open", "paid", "overdue"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => upsertDueItemServer(data.token, data));

export const deleteDueItem = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        dueItemId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => deleteDueItemServer(data.token, data.dueItemId));

export const applyPresetToJar = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        presetId: z.string().min(1).max(60),
        overrideTimezone: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    applyPresetToJarServer(data.token, data.presetId, {
      overrideTimezone: data.overrideTimezone,
    }),
  );
