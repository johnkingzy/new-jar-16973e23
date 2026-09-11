import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BrainContext } from "./access.server";
import {
  isProposalKind,
  type BrainProposalResolution,
  type ProposalKind,
  type ProposalOutcome,
} from "./proposal-kinds";

export async function listProposalResolutions(
  ctx: BrainContext,
): Promise<BrainProposalResolution[]> {
  const { data, error } = await supabaseAdmin
    .from("brain_proposal_resolutions")
    .select("proposal_id, kind, outcome, summary")
    .eq("brain_id", ctx.brain.id);
  if (error) throw new Error("Couldn't load confirmed proposals.");
  return (data ?? []).flatMap((row) => {
    if (!isProposalKind(row.kind)) return [];
    if (row.outcome !== "confirmed" && row.outcome !== "skipped") return [];
    return [
      {
        proposalId: row.proposal_id,
        kind: row.kind,
        outcome: row.outcome,
        summary: row.summary,
      },
    ];
  });
}

export async function getProposalResolution(
  ctx: BrainContext,
  proposalId: string,
): Promise<BrainProposalResolution | null> {
  const { data, error } = await supabaseAdmin
    .from("brain_proposal_resolutions")
    .select("proposal_id, kind, outcome, summary")
    .eq("brain_id", ctx.brain.id)
    .eq("proposal_id", proposalId)
    .maybeSingle();
  if (error) throw new Error("Couldn't load that proposal.");
  if (!data || !isProposalKind(data.kind)) return null;
  if (data.outcome !== "confirmed" && data.outcome !== "skipped") return null;
  return {
    proposalId: data.proposal_id,
    kind: data.kind,
    outcome: data.outcome,
    summary: data.summary,
  };
}

export async function recordProposalResolution(
  ctx: BrainContext,
  input: {
    proposalId: string;
    kind: ProposalKind;
    outcome: ProposalOutcome;
    summary: string;
    payload?: Json | undefined;
  },
): Promise<BrainProposalResolution> {
  const existing = await getProposalResolution(ctx, input.proposalId);
  if (existing) return existing;

  const { data, error } = await supabaseAdmin
    .from("brain_proposal_resolutions")
    .insert({
      proposal_id: input.proposalId,
      brain_id: ctx.brain.id,
      user_id: ctx.userId,
      kind: input.kind,
      outcome: input.outcome,
      summary: input.summary,
      payload: input.payload ?? {},
    })
    .select("proposal_id, kind, outcome, summary")
    .single();

  if (error) {
    const raced = await getProposalResolution(ctx, input.proposalId);
    if (raced) return raced;
    throw new Error("Couldn't save that confirmation.");
  }
  if (!isProposalKind(data.kind) || (data.outcome !== "confirmed" && data.outcome !== "skipped")) {
    throw new Error("Couldn't save that confirmation.");
  }
  return {
    proposalId: data.proposal_id,
    kind: data.kind,
    outcome: data.outcome,
    summary: data.summary,
  };
}
