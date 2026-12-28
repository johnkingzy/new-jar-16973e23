import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  allocateFundingPeriod as allocateFundingPeriodServer,
  closeFundingPeriod as closeFundingPeriodServer,
  createFundingPeriod as createFundingPeriodServer,
  fillPeriodFromPlans as fillPeriodFromPlansServer,
  getPlanningData as getPlanningDataServer,
  recordBorrow as recordBorrowServer,
  recordCut as recordCutServer,
  recordRestore as recordRestoreServer,
  upsertPotPlan as upsertPotPlanServer,
} from "./planning.server";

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
        periodId: z.string().uuid().nullable().optional(),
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
        fromPotId: z.string().uuid().optional(),
        periodId: z.string().uuid().nullable().optional(),
        reason: z.string().max(200).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => recordRestoreServer(data.token, data));
