import { useEffect, useRef } from "react";
import { Empty, Tag, Typography } from "antd";
import type { UIMessage } from "ai";
import type { Person } from "@/lib/pots.server";
import type { PotNode } from "@/lib/jar-types";
import { AllocateProposalCard, EntryProposalCard } from "./ProposalCard";
import type { FactOverlay, StagedFact } from "./proposal";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toolName(type: string): string | null {
  return type.startsWith("tool-") ? type.slice(5) : null;
}

export function BrainMessageList({
  messages,
  people,
  jars,
  currencySymbol,
  canEdit,
  canAllocate,
  confirming,
  onConfirmFacts,
  onSkipFacts,
  onConfirmAllocation,
}: {
  messages: UIMessage[];
  people: Person[];
  jars: PotNode[];
  currencySymbol: string;
  canEdit: boolean;
  canAllocate: boolean;
  confirming: boolean;
  onConfirmFacts: (factIds: string[], overlays: Record<string, FactOverlay>) => void;
  onSkipFacts: (factIds: string[]) => void;
  onConfirmAllocation: (payload: {
    toPotId: string;
    amountMajor: number;
    entryDate: string;
    note?: string | undefined;
  }) => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="brain-messages">
        <Empty description="Ask the jar, or drop a statement." />
      </div>
    );
  }

  return (
    <div className="brain-messages">
      {messages.map((message) => {
        const texts = message.parts.filter((p) => p.type === "text");
        const stray = texts.some(
          (p) =>
            p.type === "text" &&
            /[$€£¥₦]/.test(p.text) &&
            !message.parts.some((part) => {
              const name = toolName(part.type);
              return name === "get_totals" || name === "query_facts" || name === "query_ledger";
            }),
        );
        return (
          <div
            key={message.id}
            className={`mb-4 ${message.role === "user" ? "text-right" : "text-left"}`}
          >
            {texts.map((part, i) =>
              part.type === "text" ? (
                <Typography.Paragraph
                  key={`${message.id}-t${i}`}
                  className={
                    message.role === "user"
                      ? "mb-1 inline-block rounded-2xl bg-primary/10 px-3 py-2 text-left"
                      : "mb-1"
                  }
                >
                  {part.text}
                </Typography.Paragraph>
              ) : null,
            )}
            {stray && message.role === "assistant" && (
              <Typography.Text type="secondary" className="block text-xs">
                Number from the model, not from the jar.
              </Typography.Text>
            )}
            {message.parts.map((part, i) => {
              const name = toolName(part.type);
              if (!name) return null;
              const state = "state" in part ? String(part.state) : "";
              if (state && state !== "output-available") {
                return (
                  <Tag key={`${message.id}-${i}`} className="mb-2">
                    Looking up…
                  </Tag>
                );
              }
              const output = "output" in part ? asRecord(part.output) : null;
              if (name === "propose_entries" && output && Array.isArray(output["facts"])) {
                return (
                  <EntryProposalCard
                    key={`${message.id}-${i}`}
                    facts={output["facts"] as StagedFact[]}
                    overlays={(output["overlays"] as Record<string, FactOverlay>) ?? {}}
                    people={people}
                    jars={jars}
                    currencySymbol={currencySymbol}
                    canEdit={canEdit}
                    confirming={confirming}
                    onConfirm={onConfirmFacts}
                    onSkip={onSkipFacts}
                  />
                );
              }
              if (
                name === "propose_allocation" &&
                output &&
                typeof output["to_pot_id"] === "string"
              ) {
                return (
                  <AllocateProposalCard
                    key={`${message.id}-${i}`}
                    toPotId={output["to_pot_id"]}
                    toPotName={String(output["to_pot_name"] ?? "")}
                    amountMajor={Number(output["amount_major"] ?? 0)}
                    entryDate={String(output["entry_date"] ?? "")}
                    note={typeof output["note"] === "string" ? output["note"] : null}
                    currencySymbol={currencySymbol}
                    canAllocate={canAllocate}
                    confirming={confirming}
                    onConfirm={() =>
                      onConfirmAllocation({
                        toPotId: output["to_pot_id"] as string,
                        amountMajor: Number(output["amount_major"] ?? 0),
                        entryDate: String(output["entry_date"] ?? ""),
                        note: typeof output["note"] === "string" ? output["note"] : undefined,
                      })
                    }
                  />
                );
              }
              if (
                name === "query_ledger" ||
                name === "query_facts" ||
                name === "get_totals" ||
                name === "list_upcoming" ||
                name === "search_documents"
              ) {
                return (
                  <Tag key={`${message.id}-${i}`} className="mb-2">
                    Looked up the jar
                  </Tag>
                );
              }
              return null;
            })}
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
