import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createApiToken as createApiTokenServer,
  listApiTokens as listApiTokensServer,
  revokeApiToken as revokeApiTokenServer,
} from "./api-tokens.server";
import {
  confirmReviewFacts as confirmReviewFactsServer,
  deleteMerchantPotRule as deleteMerchantPotRuleServer,
  dismissReviewFacts as dismissReviewFactsServer,
  listMerchantPotRules as listMerchantPotRulesServer,
  listReviewQueue as listReviewQueueServer,
  upsertMerchantPotRule as upsertMerchantPotRuleServer,
} from "./imports.server";
import {
  decideChangeRequestByLink as decideChangeRequestByLinkServer,
  listChangeRequestsForJar as listChangeRequestsForJarServer,
} from "./mcp.server";

const scopeSchema = z.enum([
  "pots:read",
  "pots:write",
  "pots:import",
  "pots:delete",
  "pots:confirm",
]);

export const listApiTokens = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ token: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => listApiTokensServer(data.token));

export const createApiToken = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        name: z.string().min(1).max(80),
        scopes: z.array(scopeSchema).min(1),
        expiresAt: z.string().datetime().nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    createApiTokenServer(data.token, {
      name: data.name,
      scopes: data.scopes,
      expiresAt: data.expiresAt,
    }),
  );

export const revokeApiToken = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z.object({ token: z.string().min(1), tokenId: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data }) => revokeApiTokenServer(data.token, data.tokenId));

export const listReviewQueue = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ token: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => listReviewQueueServer(data.token));

export const confirmReviewFacts = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        factIds: z.array(z.string().uuid()).min(1).max(100),
        personId: z.string().uuid().nullable().optional(),
        personByFactId: z.record(z.string().uuid(), z.string().uuid().nullable()).optional(),
        targetPotId: z.string().uuid().optional(),
        treatMatchedPostedAsSame: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    confirmReviewFactsServer(data.token, {
      factIds: data.factIds,
      personId: data.personId,
      personByFactId: data.personByFactId,
      targetPotId: data.targetPotId,
      treatMatchedPostedAsSame: data.treatMatchedPostedAsSame,
    }),
  );

export const dismissReviewFacts = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        factIds: z.array(z.string().uuid()).min(1).max(100),
      })
      .parse(data),
  )
  .handler(async ({ data }) => dismissReviewFactsServer(data.token, data.factIds));

export const listMerchantPotRules = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ token: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => listMerchantPotRulesServer(data.token));

export const upsertMerchantPotRule = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        merchantPattern: z.string().min(1).max(120),
        targetPotId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    upsertMerchantPotRuleServer(data.token, {
      merchantPattern: data.merchantPattern,
      targetPotId: data.targetPotId,
    }),
  );

export const deleteMerchantPotRule = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z.object({ token: z.string().min(1), ruleId: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data }) => deleteMerchantPotRuleServer(data.token, data.ruleId));

export const listChangeRequests = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        status: z.enum(["pending", "confirmed", "rejected", "expired"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => listChangeRequestsForJarServer(data.token, data.status));

export const decideChangeRequest = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        token: z.string().min(1),
        changeRequestId: z.string().uuid(),
        decision: z.enum(["confirmed", "rejected"]),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    decideChangeRequestByLinkServer(data.token, data.changeRequestId, data.decision),
  );
