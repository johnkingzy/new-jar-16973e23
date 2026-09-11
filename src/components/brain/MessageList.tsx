import { useState } from "react";
import { isReasoningUIPart, isTextUIPart, isToolUIPart, type UIMessage } from "ai";

type MessagePart = UIMessage["parts"][number];
import { Check, Copy, Search } from "lucide-react";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
  ChainOfThoughtTrigger,
} from "@/components/prompt-kit/chain-of-thought";
import { ChatContainerContent, ChatContainerRoot } from "@/components/prompt-kit/chat-container";
import { FeedbackBar } from "@/components/prompt-kit/feedback-bar";
import {
  Message,
  MessageAction,
  MessageActions,
  MessageAvatar,
  MessageContent,
} from "@/components/prompt-kit/message";
import { PromptSuggestion } from "@/components/prompt-kit/prompt-suggestion";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/prompt-kit/reasoning";
import { ScrollButton } from "@/components/prompt-kit/scroll-button";
import { Steps, StepsContent, StepsItem, StepsTrigger } from "@/components/prompt-kit/steps";
import { SystemMessage } from "@/components/prompt-kit/system-message";
import { ThinkingBar } from "@/components/prompt-kit/thinking-bar";
import { Tool, type ToolPart } from "@/components/prompt-kit/tool";
import { Button } from "@/components/ui/button";
import type { Person } from "@/lib/pots.server";
import type { PotNode } from "@/lib/jar-types";
import { AllocateProposalCard, EntryProposalCard } from "./ProposalCard";
import type { FactOverlay, StagedFact } from "./proposal";

const QUERY_TOOLS = new Set([
  "query_ledger",
  "query_facts",
  "get_totals",
  "list_upcoming",
  "search_documents",
]);

const TOOL_LABELS: Record<string, string> = {
  query_ledger: "Checked the ledger",
  query_facts: "Checked pending rows",
  get_totals: "Checked totals",
  list_upcoming: "Checked upcoming",
  search_documents: "Searched documents",
};

const BRAIN_SUGGESTIONS = [
  "What's in the jar?",
  "45 out to Sam Friday",
  "What did we spend last week?",
];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toolName(part: MessagePart): string | null {
  if (part.type === "dynamic-tool") return part.toolName;
  if (part.type.startsWith("tool-")) return part.type.slice(5);
  return null;
}

function toolState(part: MessagePart): ToolPart["state"] | null {
  if (!isToolUIPart(part)) return null;
  if (
    part.state === "input-streaming" ||
    part.state === "input-available" ||
    part.state === "output-available" ||
    part.state === "output-error"
  ) {
    return part.state;
  }
  return "input-available";
}

function toToolPart(part: MessagePart): ToolPart | null {
  const name = toolName(part);
  const state = toolState(part);
  if (!name || !state || !isToolUIPart(part)) return null;
  const mapped: ToolPart = { type: name, state };
  if (part.input && typeof part.input === "object" && !Array.isArray(part.input)) {
    mapped.input = part.input as Record<string, unknown>;
  }
  if (
    "output" in part &&
    part.output &&
    typeof part.output === "object" &&
    !Array.isArray(part.output)
  ) {
    mapped.output = part.output as Record<string, unknown>;
  }
  if (part.toolCallId) mapped.toolCallId = part.toolCallId;
  if ("errorText" in part && part.errorText) mapped.errorText = part.errorText;
  return mapped;
}

function messageText(message: UIMessage): string {
  return message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("\n\n")
    .trim();
}

function waitingOnReply(messages: UIMessage[], sending: boolean): boolean {
  if (!sending) return false;
  const last = messages.at(-1);
  if (!last || last.role === "user") return true;
  if (last.role !== "assistant") return true;
  return !last.parts.some((part) => isTextUIPart(part) && part.text.trim());
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  if (!text) return null;
  return (
    <MessageAction tooltip={copied ? "Copied" : "Copy"} side="bottom">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label="Copy message"
        onClick={() => {
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          });
        }}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </Button>
    </MessageAction>
  );
}

function QueryTools({ parts, live }: { parts: MessagePart[]; live: boolean }) {
  const tools = parts
    .map((part) => ({ part, mapped: toToolPart(part), name: toolName(part) }))
    .filter((row) => row.mapped && row.name && QUERY_TOOLS.has(row.name));
  if (tools.length === 0) return null;

  if (live) {
    return (
      <ChainOfThought>
        {tools.map((row, index) => (
          <ChainOfThoughtStep
            key={`${row.mapped!.toolCallId ?? row.name}-${index}`}
            defaultOpen={row.mapped!.state !== "output-available"}
          >
            <ChainOfThoughtTrigger>{TOOL_LABELS[row.name!] ?? row.name}</ChainOfThoughtTrigger>
            <ChainOfThoughtContent>
              <Tool toolPart={row.mapped!} />
            </ChainOfThoughtContent>
          </ChainOfThoughtStep>
        ))}
      </ChainOfThought>
    );
  }

  return (
    <Steps defaultOpen={false}>
      <StepsTrigger leftIcon={<Search className="size-3.5" />} swapIconOnHover>
        Looked up the jar
      </StepsTrigger>
      <StepsContent>
        {tools.map((row, index) => (
          <StepsItem key={`${row.mapped!.toolCallId ?? row.name}-${index}`}>
            <Tool toolPart={row.mapped!} className="mt-0" />
          </StepsItem>
        ))}
      </StepsContent>
    </Steps>
  );
}

function ProposalParts({
  parts,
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
  parts: MessagePart[];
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
  return (
    <>
      {parts.map((part, i) => {
        const name = toolName(part);
        const mapped = toToolPart(part);
        if (!name || !mapped || mapped.state !== "output-available") return null;
        const output = mapped.output ?? null;
        if (name === "propose_entries" && output && Array.isArray(output["facts"])) {
          return (
            <EntryProposalCard
              key={`propose-${i}`}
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
        if (name === "propose_allocation" && output && typeof output["to_pot_id"] === "string") {
          return (
            <AllocateProposalCard
              key={`alloc-${i}`}
              toPotId={output["to_pot_id"] as string}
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
        return null;
      })}
    </>
  );
}

export function BrainMessageList({
  messages,
  sending,
  people,
  jars,
  currencySymbol,
  canEdit,
  canAllocate,
  confirming,
  onConfirmFacts,
  onSkipFacts,
  onConfirmAllocation,
  onSuggest,
  onStop,
}: {
  messages: UIMessage[];
  sending: boolean;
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
  onSuggest: (text: string) => void;
  onStop: () => void;
}) {
  const [feedbackHidden, setFeedbackHidden] = useState<string | null>(null);
  const pending = waitingOnReply(messages, sending);
  const lastAssistant = [...messages].reverse().find((row) => row.role === "assistant");

  return (
    <ChatContainerRoot className="brain-messages relative flex-1">
      <ChatContainerContent className="gap-5 px-4 py-4">
        {messages.length === 0 && !sending ? (
          <div className="flex flex-1 flex-col items-start justify-center gap-3 py-8">
            <p className="font-display text-base font-semibold text-foreground">Ask the jar</p>
            <p className="text-muted-foreground max-w-[16rem] text-sm">
              Drop a statement, or start with one of these.
            </p>
            <div className="flex flex-wrap gap-2">
              {BRAIN_SUGGESTIONS.map((suggestion) => (
                <PromptSuggestion
                  key={suggestion}
                  size="sm"
                  className="h-auto max-w-full whitespace-normal rounded-full px-3 py-1.5 text-left text-xs"
                  onClick={() => onSuggest(suggestion)}
                >
                  {suggestion}
                </PromptSuggestion>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message) => {
          if (message.role === "system") {
            const text = messageText(message);
            if (!text) return null;
            return (
              <SystemMessage key={message.id} variant="action" fill>
                {text}
              </SystemMessage>
            );
          }

          const texts = message.parts.filter(isTextUIPart);
          const reasoning = message.parts.filter(isReasoningUIPart);
          const reasoningText = reasoning.map((part) => part.text).join("\n\n");
          const reasoningLive = sending && reasoning.some((part) => part.state === "streaming");
          const queryLive =
            sending &&
            message.parts.some((part) => {
              const name = toolName(part);
              const state = toolState(part);
              return Boolean(
                name && QUERY_TOOLS.has(name) && state && state !== "output-available",
              );
            });
          const text = texts.map((part) => part.text).join("\n\n");
          const stray =
            message.role === "assistant" &&
            texts.some((part) => /[$€£¥₦]/.test(part.text)) &&
            !message.parts.some((part) => {
              const name = toolName(part);
              return name === "get_totals" || name === "query_facts" || name === "query_ledger";
            });
          const showFeedback =
            message.role === "assistant" &&
            lastAssistant?.id === message.id &&
            !sending &&
            feedbackHidden !== message.id &&
            Boolean(text);

          if (message.role === "user") {
            return (
              <Message key={message.id} className="flex-row-reverse items-end">
                <MessageAvatar src="" alt="You" fallback="You" />
                <MessageContent className="bg-primary/10 not-prose max-w-[85%] rounded-2xl px-3 py-2">
                  {text}
                </MessageContent>
              </Message>
            );
          }

          return (
            <Message key={message.id} className="items-start">
              <MessageAvatar
                src=""
                alt="Jar"
                fallback="Jar"
                className="bg-primary/15 text-primary"
              />
              <div className="min-w-0 flex-1 space-y-2">
                {reasoningText ? (
                  <Reasoning isStreaming={reasoningLive}>
                    <ReasoningTrigger className="text-muted-foreground text-xs">
                      Thinking
                    </ReasoningTrigger>
                    <ReasoningContent markdown className="text-xs">
                      {reasoningText}
                    </ReasoningContent>
                  </Reasoning>
                ) : null}

                <QueryTools parts={message.parts} live={queryLive} />

                <ProposalParts
                  parts={message.parts}
                  people={people}
                  jars={jars}
                  currencySymbol={currencySymbol}
                  canEdit={canEdit}
                  canAllocate={canAllocate}
                  confirming={confirming}
                  onConfirmFacts={onConfirmFacts}
                  onSkipFacts={onSkipFacts}
                  onConfirmAllocation={onConfirmAllocation}
                />

                {text ? (
                  <MessageContent
                    markdown
                    className="bg-transparent p-0 max-w-none prose-sm dark:prose-invert prose-p:my-1.5 prose-headings:font-display prose-headings:text-foreground prose-pre:bg-transparent prose-pre:p-0"
                  >
                    {text}
                  </MessageContent>
                ) : null}

                {stray ? (
                  <SystemMessage variant="warning" fill>
                    Number from the model, not from the jar.
                  </SystemMessage>
                ) : null}

                {text ? (
                  <MessageActions>
                    <CopyAction text={text} />
                  </MessageActions>
                ) : null}

                {showFeedback ? (
                  <FeedbackBar
                    className="w-full"
                    title="Was this useful?"
                    onHelpful={() => setFeedbackHidden(message.id)}
                    onNotHelpful={() => setFeedbackHidden(message.id)}
                    onClose={() => setFeedbackHidden(message.id)}
                  />
                ) : null}
              </div>
            </Message>
          );
        })}

        {pending ? (
          <Message className="items-start">
            <MessageAvatar src="" alt="Jar" fallback="Jar" className="bg-primary/15 text-primary" />
            <ThinkingBar
              className="pt-1"
              text="Looking at the jar"
              stopLabel="Stop"
              onStop={onStop}
            />
          </Message>
        ) : null}
      </ChatContainerContent>
      <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
        <div className="pointer-events-auto">
          <ScrollButton aria-label="Scroll to latest" />
        </div>
      </div>
    </ChatContainerRoot>
  );
}
