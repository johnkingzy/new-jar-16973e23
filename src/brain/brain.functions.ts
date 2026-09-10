import { createServerFn } from "@tanstack/react-start";
import { brainStatus as brainStatusServer } from "./access.server";
import { brainStatusInput } from "./schema";

export const brainStatus = createServerFn({ method: "POST" })
  .inputValidator((data) => brainStatusInput.parse(data))
  .handler(async ({ data }) => brainStatusServer(data.token, data.potId));
