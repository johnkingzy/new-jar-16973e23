import { useMemo, useState } from "react";
import { Button, Card, Select, Space, Tag, Typography } from "antd";
import { formatCurrency } from "@/lib/jar-format";
import type { Person } from "@/lib/pots.server";
import type { PotNode } from "@/lib/jar-types";
import type { BrainProposalResolution } from "@/brain/proposal-kinds";
import { everyFactHasPerson, type FactOverlay, type StagedFact } from "./proposal";

function ResolvedSummary({ resolution }: { resolution: BrainProposalResolution }) {
  return (
    <Card size="small" className="mb-3">
      <Typography.Text>
        {resolution.outcome === "skipped" ? "Skipped. " : "Done. "}
        {resolution.summary}
      </Typography.Text>
    </Card>
  );
}

function money(symbol: string, amountMinor: number, direction?: "in" | "out") {
  const sign = direction === "in" ? "+" : direction === "out" ? "−" : "";
  return `${sign}${formatCurrency(symbol, amountMinor)}`;
}

export function EntryProposalCard({
  proposalId,
  facts,
  overlays,
  people,
  jars,
  currencySymbol,
  canEdit,
  confirming,
  resolution,
  onConfirm,
  onSkip,
}: {
  proposalId: string;
  facts: StagedFact[];
  overlays: Record<string, FactOverlay>;
  people: Person[];
  jars: PotNode[];
  currencySymbol: string;
  canEdit: boolean;
  confirming: boolean;
  resolution?: BrainProposalResolution | undefined;
  onConfirm: (
    proposalId: string,
    factIds: string[],
    nextOverlays: Record<string, FactOverlay>,
  ) => void;
  onSkip: (proposalId: string, factIds: string[]) => void;
}) {
  const [local, setLocal] = useState(overlays);
  const active = people.filter((p) => !p.archived);
  const ready = useMemo(() => everyFactHasPerson(facts, local), [facts, local]);

  if (resolution) return <ResolvedSummary resolution={resolution} />;

  return (
    <Card size="small" className="mb-3" title="Proposed entries">
      <Space direction="vertical" className="w-full" size="small">
        {facts.map((fact) => {
          const personId = local[fact.id]?.personId ?? fact.person_id ?? undefined;
          const targetPotId = local[fact.id]?.targetPotId ?? fact.target_pot_id;
          return (
            <div key={fact.id} className="rounded-lg border border-border px-2 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <Typography.Text strong>
                  {money(currencySymbol, fact.amount, fact.direction)}
                </Typography.Text>
                <Typography.Text type="secondary">{fact.entry_date}</Typography.Text>
              </div>
              <Typography.Text type="secondary" className="block">
                {fact.merchant || fact.note || "No note"}
              </Typography.Text>
              {canEdit && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Select
                    size="small"
                    placeholder="Person"
                    value={personId}
                    onChange={(value) =>
                      setLocal((prev) => ({
                        ...prev,
                        [fact.id]: { ...prev[fact.id], personId: value },
                      }))
                    }
                    options={active.map((p) => ({ value: p.id, label: p.name }))}
                  />
                  <Select
                    size="small"
                    placeholder="Jar"
                    value={targetPotId}
                    onChange={(value) =>
                      setLocal((prev) => ({
                        ...prev,
                        [fact.id]: { ...prev[fact.id], targetPotId: value },
                      }))
                    }
                    options={jars.map((j) => ({ value: j.id, label: j.name }))}
                  />
                </div>
              )}
            </div>
          );
        })}
        {canEdit && (
          <Space>
            <Button
              type="primary"
              disabled={!ready}
              loading={confirming}
              onClick={() =>
                onConfirm(
                  proposalId,
                  facts.map((f) => f.id),
                  local,
                )
              }
            >
              Confirm
            </Button>
            <Button
              loading={confirming}
              onClick={() =>
                onSkip(
                  proposalId,
                  facts.map((f) => f.id),
                )
              }
            >
              Skip
            </Button>
          </Space>
        )}
        {!ready && canEdit && (
          <Typography.Text type="secondary">Pick a person on every row.</Typography.Text>
        )}
      </Space>
    </Card>
  );
}

export function AllocateProposalCard({
  proposalId,
  toPotId,
  toPotName,
  amountMajor,
  entryDate,
  note,
  currencySymbol,
  canAllocate,
  confirming,
  resolution,
  onConfirm,
  onSkip,
}: {
  proposalId: string;
  toPotId: string;
  toPotName: string;
  amountMajor: number;
  entryDate: string;
  note: string | null;
  currencySymbol: string;
  canAllocate: boolean;
  confirming: boolean;
  resolution?: BrainProposalResolution | undefined;
  onConfirm: (proposalId: string) => void;
  onSkip: (proposalId: string) => void;
}) {
  if (resolution) return <ResolvedSummary resolution={resolution} />;

  return (
    <Card size="small" className="mb-3" title="Move money">
      <Space direction="vertical" size="small">
        <div>
          <Tag>{entryDate}</Tag>
          {currencySymbol}
          {amountMajor.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
          {" into "}
          {toPotName}
        </div>
        {note && <Typography.Text type="secondary">{note}</Typography.Text>}
        {canAllocate && (
          <Space>
            <Button type="primary" loading={confirming} onClick={() => onConfirm(proposalId)}>
              Confirm move
            </Button>
            <Button loading={confirming} onClick={() => onSkip(proposalId)}>
              Skip
            </Button>
          </Space>
        )}
        <Typography.Text type="secondary" className="text-xs">
          This files money from this jar into {toPotName}. It is not a spend that lives there.
        </Typography.Text>
      </Space>
    </Card>
  );
}

export function ChangeProposalCard({
  title,
  lines,
  canWrite,
  confirming,
  resolution,
  confirmLabel,
  onConfirm,
  onSkip,
}: {
  title: string;
  lines: string[];
  canWrite: boolean;
  confirming: boolean;
  resolution?: BrainProposalResolution | undefined;
  confirmLabel: string;
  onConfirm: () => void;
  onSkip: () => void;
}) {
  if (resolution) return <ResolvedSummary resolution={resolution} />;

  return (
    <Card size="small" className="mb-3" title={title}>
      <Space direction="vertical" className="w-full" size="small">
        {lines.map((line) => (
          <Typography.Text key={line}>{line}</Typography.Text>
        ))}
        {canWrite && (
          <Space>
            <Button type="primary" loading={confirming} onClick={onConfirm}>
              {confirmLabel}
            </Button>
            <Button loading={confirming} onClick={onSkip}>
              Skip
            </Button>
          </Space>
        )}
      </Space>
    </Card>
  );
}
