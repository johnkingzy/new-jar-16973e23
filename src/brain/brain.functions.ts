import { createServerFn } from "@tanstack/react-start";
import { brainStatus as brainStatusServer, requireBrainContext } from "./access.server";
import {
  confirmFacts as confirmFactsServer,
  confirmAllocation as confirmAllocationServer,
  confirmChange as confirmChangeServer,
  dismissFacts as dismissFactsServer,
  patchFact as patchFactServer,
  skipProposal as skipProposalServer,
} from "./confirm.server";
import {
  listMessageFeedback as listMessageFeedbackServer,
  setMessageFeedback as setMessageFeedbackServer,
} from "./feedback.server";
import { listProposalResolutions as listProposalResolutionsServer } from "./proposals.server";
import {
  brainStatusInput,
  confirmAllocationInput,
  confirmChangeInput,
  confirmFactsInput,
  deleteBrainSourceInput,
  dismissFactsInput,
  listFeedbackInput,
  patchFactInput,
  setFeedbackInput,
  skipProposalInput,
  threadIdInput,
  tokenPotInput,
} from "./schema";
import {
  deleteBrainSource as deleteBrainSourceServer,
  wipeBrain as wipeBrainServer,
  listBrainSources as listBrainSourcesServer,
} from "./sources.server";
import {
  createBrainThread as createBrainThreadServer,
  listBrainMessages as listBrainMessagesServer,
  listBrainThreads as listBrainThreadsServer,
} from "./threads.server";

export const brainStatus = createServerFn({ method: "POST" })
  .inputValidator((data) => brainStatusInput.parse(data))
  .handler(async ({ data }) => brainStatusServer(data.token, data.potId));

export const listBrainThreads = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenPotInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return listBrainThreadsServer(ctx);
  });

export const createBrainThread = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenPotInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return createBrainThreadServer(ctx);
  });

export const listBrainMessages = createServerFn({ method: "POST" })
  .inputValidator((data) => threadIdInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return listBrainMessagesServer(ctx, data.threadId);
  });

export const listBrainSources = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenPotInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return listBrainSourcesServer(ctx);
  });

export const wipeBrain = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenPotInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return wipeBrainServer(ctx);
  });

export const deleteBrainSource = createServerFn({ method: "POST" })
  .inputValidator((data) => deleteBrainSourceInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return deleteBrainSourceServer(ctx, data.sourceId);
  });

export const confirmFacts = createServerFn({ method: "POST" })
  .inputValidator((data) => confirmFactsInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return confirmFactsServer(ctx, {
      proposalId: data.proposalId,
      factIds: data.factIds,
      overlays: data.overlays,
      treatMatchedAsSame: data.treatMatchedAsSame,
    });
  });

export const dismissFacts = createServerFn({ method: "POST" })
  .inputValidator((data) => dismissFactsInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return dismissFactsServer(ctx, data.factIds, data.proposalId);
  });

export const patchFact = createServerFn({ method: "POST" })
  .inputValidator((data) => patchFactInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return patchFactServer(ctx, data);
  });

export const confirmAllocation = createServerFn({ method: "POST" })
  .inputValidator((data) => confirmAllocationInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return confirmAllocationServer(ctx, data);
  });

export const listBrainProposalResolutions = createServerFn({ method: "POST" })
  .inputValidator((data) => tokenPotInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return listProposalResolutionsServer(ctx);
  });

export const skipBrainProposal = createServerFn({ method: "POST" })
  .inputValidator((data) => skipProposalInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return skipProposalServer(ctx, data);
  });

export const confirmBrainChange = createServerFn({ method: "POST" })
  .inputValidator((data) => confirmChangeInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return confirmChangeServer(ctx, data);
  });

export const listBrainFeedback = createServerFn({ method: "POST" })
  .inputValidator((data) => listFeedbackInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return listMessageFeedbackServer(ctx, data.threadId);
  });

export const setBrainFeedback = createServerFn({ method: "POST" })
  .inputValidator((data) => setFeedbackInput.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireBrainContext(data.token, data.potId);
    return setMessageFeedbackServer(ctx, data);
  });
