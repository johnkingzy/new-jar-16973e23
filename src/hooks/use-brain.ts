import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { BrainFeedbackVote } from "@/brain/types";
import type { ProposalKind } from "@/brain/proposal-kinds";
import {
  brainStatus,
  confirmAllocation,
  confirmBrainChange,
  confirmFacts,
  createBrainThread,
  deleteBrainSource,
  dismissFacts,
  listBrainFeedback,
  listBrainMessages,
  listBrainProposalResolutions,
  listBrainSources,
  listBrainThreads,
  patchFact,
  setBrainFeedback,
  skipBrainProposal,
} from "@/brain/brain.functions";
import { supabase } from "@/integrations/supabase/client";
import { useNotify } from "@/hooks/use-notify";

function potArgs(token: string, potId: string | undefined) {
  return potId ? { token, potId } : { token };
}

export function useBrainStatus(token: string, potId: string | undefined, signedIn: boolean) {
  const statusFn = useServerFn(brainStatus);
  return useQuery({
    queryKey: ["brain", "status", token, potId ?? "root"],
    queryFn: () => statusFn({ data: potArgs(token, potId) }),
    enabled: signedIn,
  });
}

export function useBrainThreads(token: string, potId: string | undefined, enabled: boolean) {
  const listFn = useServerFn(listBrainThreads);
  return useQuery({
    queryKey: ["brain", "threads", token, potId ?? "root"],
    queryFn: () => listFn({ data: potArgs(token, potId) }),
    enabled,
  });
}

export function useBrainSources(token: string, potId: string | undefined, enabled: boolean) {
  const listFn = useServerFn(listBrainSources);
  return useQuery({
    queryKey: ["brain", "sources", token, potId ?? "root"],
    queryFn: () => listFn({ data: potArgs(token, potId) }),
    enabled,
    refetchInterval: (query) => {
      const rows = query.state.data;
      if (
        !rows?.some(
          (s) => s.status === "queued" || s.status === "extracting" || s.indexStatus === "pending",
        )
      ) {
        return false;
      }
      return 2000;
    },
  });
}

export function useBrainResolutions(token: string, potId: string | undefined, enabled: boolean) {
  const listFn = useServerFn(listBrainProposalResolutions);
  return useQuery({
    queryKey: ["brain", "resolutions", token, potId ?? "root"],
    queryFn: () => listFn({ data: potArgs(token, potId) }),
    enabled,
  });
}

export function useBrainFeedback(
  token: string,
  potId: string | undefined,
  threadId: string | null,
  enabled: boolean,
) {
  const listFn = useServerFn(listBrainFeedback);
  return useQuery({
    queryKey: ["brain", "feedback", token, potId ?? "root", threadId],
    queryFn: () =>
      listFn({
        data: { ...potArgs(token, potId), threadId: threadId! },
      }),
    enabled: enabled && Boolean(threadId),
  });
}

export function useBrainMessages(
  token: string,
  potId: string | undefined,
  threadId: string | null,
  enabled: boolean,
) {
  const listFn = useServerFn(listBrainMessages);
  return useQuery({
    queryKey: ["brain", "messages", token, potId ?? "root", threadId],
    queryFn: () =>
      listFn({
        data: { ...potArgs(token, potId), threadId: threadId! },
      }),
    enabled: enabled && Boolean(threadId),
  });
}

export function useBrainMutations(token: string, potId: string | undefined) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const args = potArgs(token, potId);
  const createThreadFn = useServerFn(createBrainThread);
  const confirmFn = useServerFn(confirmFacts);
  const dismissFn = useServerFn(dismissFacts);
  const patchFn = useServerFn(patchFact);
  const allocateFn = useServerFn(confirmAllocation);
  const changeFn = useServerFn(confirmBrainChange);
  const skipFn = useServerFn(skipBrainProposal);
  const feedbackFn = useServerFn(setBrainFeedback);
  const deleteSourceFn = useServerFn(deleteBrainSource);

  const invalidateBrain = () => {
    queryClient.invalidateQueries({ queryKey: ["brain"] });
    queryClient.invalidateQueries({ queryKey: ["pot", token] });
  };

  return {
    createThread: useMutation({
      mutationFn: () => createThreadFn({ data: args }),
      onSuccess: invalidateBrain,
      onError: (err: Error) => notify.fail(err.message),
    }),
    confirmFacts: useMutation({
      mutationFn: (input: {
        proposalId?: string | undefined;
        factIds: string[];
        overlays?:
          | Record<string, { personId?: string | undefined; targetPotId?: string | undefined }>
          | undefined;
        treatMatchedAsSame?: string[] | undefined;
      }) => confirmFn({ data: { ...args, ...input } }),
      onSuccess: (result) => {
        invalidateBrain();
        notify.ok(result.summary);
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
    dismissFacts: useMutation({
      mutationFn: (input: { factIds: string[]; proposalId?: string | undefined }) =>
        dismissFn({ data: { ...args, ...input } }),
      onSuccess: (result) => {
        invalidateBrain();
        notify.ok(result.summary);
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
    patchFact: useMutation({
      mutationFn: (input: {
        factId: string;
        personId?: string | undefined;
        targetPotId?: string | undefined;
      }) => patchFn({ data: { ...args, ...input } }),
      onError: (err: Error) => notify.fail(err.message),
    }),
    confirmAllocation: useMutation({
      mutationFn: (input: {
        proposalId?: string | undefined;
        toPotId: string;
        amountMajor: number;
        entryDate: string;
        note?: string | undefined;
      }) => allocateFn({ data: { ...args, ...input } }),
      onSuccess: (result) => {
        invalidateBrain();
        notify.ok(result.summary);
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
    confirmChange: useMutation({
      mutationFn: (input: {
        proposalId: string;
        kind: Exclude<ProposalKind, "entries" | "allocate">;
        entryId?: string | undefined;
        ruleId?: string | undefined;
        potIdForWrite?: string | undefined;
        direction?: "in" | "out" | undefined;
        amountMajor?: number | undefined;
        entryDate?: string | undefined;
        nextDate?: string | undefined;
        note?: string | null | undefined;
        personId?: string | undefined;
        frequency?: string | undefined;
        paused?: boolean | undefined;
        endDate?: string | null | undefined;
        summary?: string | undefined;
      }) => changeFn({ data: { ...args, ...input } }),
      onSuccess: (result) => {
        invalidateBrain();
        notify.ok(result.summary);
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
    skipProposal: useMutation({
      mutationFn: (input: {
        proposalId: string;
        kind: ProposalKind;
        factIds?: string[] | undefined;
        summary?: string | undefined;
      }) => skipFn({ data: { ...args, ...input } }),
      onSuccess: (result) => {
        invalidateBrain();
        notify.ok(result.summary);
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
    setFeedback: useMutation({
      mutationFn: (input: { threadId: string; messageId: string; vote: BrainFeedbackVote }) =>
        feedbackFn({ data: { ...args, ...input } }),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["brain", "feedback"] });
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
    deleteSource: useMutation({
      mutationFn: (sourceId: string) => deleteSourceFn({ data: { ...args, sourceId } }),
      onSuccess: () => {
        invalidateBrain();
        notify.ok("Removed");
      },
      onError: (err: Error) => notify.fail(err.message),
    }),
  };
}

export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const access = data.session?.access_token;
  if (!access) throw new Error("Sign in with your email first.");
  return { Authorization: `Bearer ${access}` };
}

export async function uploadBrainFile(
  token: string,
  potId: string | undefined,
  file: File,
): Promise<{ sourceId: string; digest: string; reused: boolean }> {
  const headers = await authHeaders();
  const form = new FormData();
  form.set("token", token);
  if (potId) form.set("potId", potId);
  form.set("file", file);
  const res = await fetch("/api/brain/upload", { method: "POST", headers, body: form });
  const body = (await res.json()) as {
    error?: string;
    sourceId?: string;
    digest?: string;
    reused?: boolean;
  };
  if (!res.ok || !body.sourceId || !body.digest) {
    throw new Error(body.error ?? "Couldn't upload that file.");
  }
  return { sourceId: body.sourceId, digest: body.digest, reused: Boolean(body.reused) };
}

export async function kickIngest(
  token: string,
  potId: string | undefined,
  sourceId?: string | undefined,
): Promise<{ status: string; factCount?: number; error?: string }> {
  const headers = await authHeaders();
  const res = await fetch("/api/brain/ingest", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      token,
      ...(potId ? { potId } : {}),
      ...(sourceId ? { sourceId } : {}),
    }),
  });
  const body = (await res.json()) as {
    error?: string;
    status?: string;
    factCount?: number;
  };
  if (!res.ok) throw new Error(body.error ?? "Couldn't read that file.");
  return {
    status: body.status ?? "idle",
    ...(body.factCount != null ? { factCount: body.factCount } : {}),
    ...(body.error ? { error: body.error } : {}),
  };
}
