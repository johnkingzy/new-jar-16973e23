import { createServerFn } from "@tanstack/react-start";
import { brainStatus as brainStatusServer, requireBrainContext } from "./access.server";
import { brainStatusInput, threadIdInput, tokenPotInput } from "./schema";
import {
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
