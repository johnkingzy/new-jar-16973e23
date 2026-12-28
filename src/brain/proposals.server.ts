import type { Json } from "@/db/types";
import { getDb } from "@/lib/cf-env.server";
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
  const db = await getDb();
  const res = await db
    .prepare(
      `SELECT proposal_id, kind, outcome, summary
       FROM brain_proposal_resolutions
       WHERE brain_id = ?`,
    )
    .bind(ctx.brain.id)
    .all<{ proposal_id: string; kind: string; outcome: string; summary: string }>();

  return (res.results ?? []).flatMap((row) => {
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
  const db = await getDb();
  const data = await db
    .prepare(
      `SELECT proposal_id, kind, outcome, summary
       FROM brain_proposal_resolutions
       WHERE brain_id = ? AND proposal_id = ?
       LIMIT 1`,
    )
    .bind(ctx.brain.id, proposalId)
    .first<{ proposal_id: string; kind: string; outcome: string; summary: string }>();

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

  const db = await getDb();
  await db
    .prepare(
      `INSERT INTO brain_proposal_resolutions (proposal_id, brain_id, user_id, kind, outcome, summary, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(proposal_id) DO NOTHING`,
    )
    .bind(
      input.proposalId,
      ctx.brain.id,
      ctx.userId,
      input.kind,
      input.outcome,
      input.summary,
      JSON.stringify(input.payload ?? {}),
    )
    .run();

  const saved = await getProposalResolution(ctx, input.proposalId);
  if (!saved) throw new Error("Couldn't save that confirmation.");
  return saved;
}
