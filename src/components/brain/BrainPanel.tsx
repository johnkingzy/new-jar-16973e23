import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Drawer, Grid } from "antd";
import { DefaultChatTransport } from "ai";
import { useChat } from "@ai-sdk/react";
import { motion, useReducedMotion } from "framer-motion";
import { Menu, SquarePen, X } from "lucide-react";
import { formatChatWhen } from "@/lib/chat-time";
import { decideHydrate } from "@/brain/hydrate";
import { useQueryClient } from "@tanstack/react-query";
import type { BrainProposalResolution, ProposalKind } from "@/brain/proposal-kinds";
import { SHARED_BRAIN_COPY, type BrainStatus } from "@/brain/types";
import { FileUpload, FileUploadContent } from "@/components/prompt-kit/file-upload";
import { SystemMessage } from "@/components/prompt-kit/system-message";
import {
  authHeaders,
  kickIngest,
  uploadBrainFile,
  useBrainFeedback,
  useBrainMessages,
  useBrainMutations,
  useBrainResolutions,
  useBrainSources,
  useBrainThreads,
} from "@/hooks/use-brain";
import { useNotify } from "@/hooks/use-notify";
import type { Person } from "@/lib/pots.server";
import type { PotNode } from "@/lib/jar-types";
import { BRAIN_UPLOAD_ACCEPT, BrainComposer } from "./Composer";
import { BrainMessageList } from "./MessageList";
import { SourceChips } from "./SourceChip";
import type { UIMessage } from "ai";

function copyKey(token: string, potId: string | undefined) {
  return `brain-copy-seen:${token}:${potId ?? "root"}`;
}

type ChatMessage = UIMessage<{ createdAt?: string }>;

function toUiMessages(
  rows: {
    id: string;
    clientMessageId: string | null;
    role: string;
    parts: unknown;
    createdAt: string;
  }[],
): ChatMessage[] {
  return rows.map((row) => ({
    id: row.clientMessageId ?? row.id,
    role: row.role === "assistant" || row.role === "system" ? row.role : "user",
    metadata: { createdAt: row.createdAt },
    parts: Array.isArray(row.parts)
      ? (row.parts as ChatMessage["parts"])
      : [{ type: "text", text: "" }],
  }));
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asUuid(value: string): string | undefined {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : undefined;
}

function lastUserText(messages: UIMessage[]): { id: string; text: string } | null {
  const last = messages.at(-1);
  if (!last) return null;
  const part = last.parts.find((item) => item.type === "text");
  const text = part && part.type === "text" ? part.text : "";
  return { id: last.id, text };
}

export function BrainPanel({
  open,
  onClose,
  token,
  potId,
  jarName,
  currencySymbol,
  people,
  children,
  canEdit,
  canAllocate,
  status,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  potId: string | undefined;
  jarName: string;
  currencySymbol: string;
  people: Person[];
  children: PotNode[];
  canEdit: boolean;
  canAllocate: boolean;
  status: Extract<BrainStatus, { enabled: true }>;
}) {
  const screens = Grid.useBreakpoint();
  const desktop = Boolean(screens.lg);
  const reduce = useReducedMotion();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [showCopy, setShowCopy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [localResolutions, setLocalResolutions] = useState<Record<string, BrainProposalResolution>>(
    {},
  );
  const creatingRef = useRef(false);
  const hydratedThread = useRef<string | null>(null);
  const threads = useBrainThreads(token, potId, open);
  const sources = useBrainSources(token, potId, open);
  const history = useBrainMessages(token, potId, threadId, open);
  const serverResolutions = useBrainResolutions(token, potId, open);
  const feedback = useBrainFeedback(token, potId, threadId, open);
  const mutations = useBrainMutations(token, potId);
  const createThread = mutations.createThread.mutate;
  const jars: PotNode[] = useMemo(
    () => [
      {
        id: status.potId,
        name: jarName,
        parent_pot_id: null,
        balance: 0,
        rollup: 0,
        allocated: 0,
        childCount: children.length,
      },
      ...children,
    ],
    [status.potId, jarName, children],
  );

  useEffect(() => {
    if (!open) return;
    try {
      const key = copyKey(token, potId);
      if (!sessionStorage.getItem(key)) {
        setShowCopy(true);
        sessionStorage.setItem(key, "1");
      }
    } catch {
      setShowCopy(true);
    }
  }, [open, token, potId]);

  useEffect(() => {
    if (!open || !threads.isSuccess) return;
    if (threads.data.length === 0) {
      if (creatingRef.current) return;
      creatingRef.current = true;
      createThread(undefined, {
        onSuccess: (thread) => setThreadId(thread.id),
        onSettled: () => {
          creatingRef.current = false;
        },
      });
      return;
    }
    if (!threadId || !threads.data.some((row) => row.id === threadId)) {
      setThreadId(threads.data[0]!.id);
    }
  }, [open, threads.isSuccess, threads.data, threadId, createThread]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/brain/chat",
        headers: authHeaders,
        prepareSendMessagesRequest: ({ messages: next }) => {
          const last = lastUserText(next);
          if (!last?.id || !last.text.trim() || !threadId) {
            throw new Error("Nothing to send.");
          }
          return {
            body: {
              token,
              ...(potId ? { potId } : {}),
              threadId,
              text: last.text,
              client_message_id: last.id,
            },
          };
        },
      }),
    [token, potId, threadId],
  );

  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    stop,
    status: chatStatus,
    error,
  } = useChat<ChatMessage>({
    id: threadId ?? "pending",
    transport,
    onError: (err) => notify.fail(err.message),
    onFinish: () => {
      void queryClient.invalidateQueries({ queryKey: ["brain"] });
    },
  });

  useEffect(() => {
    if (!threadId || !history.isSuccess) return;
    const decision = decideHydrate({
      threadId,
      hydratedThread: hydratedThread.current,
      streaming: chatStatus === "streaming" || chatStatus === "submitted",
      localCount: messages.length,
      dbCount: history.data?.length ?? 0,
    });
    if (decision === "skip") return;
    hydratedThread.current = threadId;
    setMessages(toUiMessages(history.data ?? []));
  }, [threadId, history.isSuccess, history.data, chatStatus, messages.length, setMessages]);

  const sourceRows = sources.data;
  const refetchSources = sources.refetch;
  useEffect(() => {
    if (!open) return;
    const needsWork = (sourceRows ?? []).some(
      (row) =>
        row.status === "queued" || row.status === "extracting" || row.indexStatus === "pending",
    );
    if (!needsWork) return;
    let cancelled = false;
    void kickIngest(token, potId)
      .then((result) => {
        if (cancelled || result.status === "idle") return;
        void refetchSources();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, sourceRows, refetchSources, token, potId]);

  const sending = chatStatus === "streaming" || chatStatus === "submitted";
  const confirming =
    mutations.confirmFacts.isPending ||
    mutations.confirmAllocation.isPending ||
    mutations.confirmChange.isPending ||
    mutations.skipProposal.isPending ||
    mutations.dismissFacts.isPending;

  const resolutions = useMemo(() => {
    const next: Record<string, BrainProposalResolution> = { ...localResolutions };
    for (const row of serverResolutions.data ?? []) next[row.proposalId] = row;
    return next;
  }, [localResolutions, serverResolutions.data]);

  const votedMessageIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of feedback.data ?? []) {
      ids.add(row.messageId);
      if (row.clientMessageId) {
        ids.add(row.clientMessageId);
        if (row.clientMessageId.startsWith("a:")) ids.add(row.clientMessageId.slice(2));
      }
    }
    return ids;
  }, [feedback.data]);

  const currentThread = (threads.data ?? []).find((row) => row.id === threadId);
  const threadTitle = currentThread?.title?.trim() || "New chat";

  const rememberResolution = (row: BrainProposalResolution) => {
    setLocalResolutions((prev) => ({ ...prev, [row.proposalId]: row }));
  };

  const startNewChat = () => {
    createThread(undefined, {
      onSuccess: (thread) => {
        setThreadId(thread.id);
        setHistoryOpen(false);
      },
    });
  };

  const kickFile = async (file: File) => {
    try {
      const uploaded = await uploadBrainFile(token, potId, file);
      notify.ok(uploaded.reused ? "Already in this jar" : "Reading…");
      let guard = 0;
      let nextStatus = "queued";
      while (
        guard < 20 &&
        (nextStatus === "queued" ||
          nextStatus === "extracting" ||
          nextStatus === "busy" ||
          nextStatus === "waiting_for_index" ||
          nextStatus === "indexing")
      ) {
        const result = await kickIngest(token, potId, uploaded.sourceId);
        nextStatus = result.status;
        if (nextStatus === "ready") {
          notify.ok(result.factCount ? `${result.factCount} rows ready` : "Ready");
          break;
        }
        if (nextStatus === "failed") {
          notify.fail(result.error ?? "Couldn't read that file.");
          break;
        }
        if (nextStatus === "idle") break;
        guard += 1;
        if (
          nextStatus === "busy" ||
          nextStatus === "indexing" ||
          nextStatus === "waiting_for_index"
        ) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      void sources.refetch();
      void queryClient.invalidateQueries({ queryKey: ["brain"] });
    } catch (err) {
      notify.fail(err instanceof Error ? err.message : "Couldn't upload that file.");
    }
  };

  return (
    <Drawer
      className="brain-drawer"
      rootClassName="brain-drawer"
      open={open}
      onClose={onClose}
      placement={desktop ? "right" : "bottom"}
      destroyOnHidden
      {...(desktop ? { width: 420 } : { height: "min(92dvh, 720px)" })}
      title={
        <div className="brain-drawer-title">
          <Button
            type="text"
            aria-label="Chats"
            className="shrink-0"
            onClick={() => setHistoryOpen(true)}
            icon={<Menu size={18} />}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-base font-bold">{threadTitle}</div>
            <div className="text-muted-foreground truncate text-xs">{jarName}</div>
          </div>
          <Button
            type="text"
            aria-label="New Chat"
            className="brain-new-chat shrink-0"
            onClick={startNewChat}
          >
            <SquarePen size={16} />
            <span>New Chat</span>
          </Button>
        </div>
      }
    >
      <motion.div
        className="brain-panel"
        initial={reduce ? false : { y: desktop ? 0 : 18, opacity: 0.72 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
      >
        {historyOpen ? (
          <div className="brain-history-panel" role="dialog" aria-label="Chats">
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div className="font-display font-bold">Chats</div>
              <Button
                type="text"
                aria-label="Close chats"
                onClick={() => setHistoryOpen(false)}
                icon={<X size={16} />}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              <div className="flex flex-col gap-1">
                {(threads.data ?? []).map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    className={`rounded-lg px-3 py-2 text-left text-sm ${
                      row.id === threadId ? "bg-primary/10 font-medium" : "hover:bg-muted"
                    }`}
                    onClick={() => {
                      setThreadId(row.id);
                      setHistoryOpen(false);
                    }}
                  >
                    <div className="truncate">{row.title?.trim() || "New chat"}</div>
                    <div className="text-muted-foreground mt-0.5 text-xs">
                      {formatChatWhen(row.updatedAt)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
        <FileUpload
          accept={BRAIN_UPLOAD_ACCEPT}
          multiple={false}
          disabled={!threadId}
          onFilesAdded={(files) => {
            const file = files[0];
            if (file) void kickFile(file);
          }}
        >
          {showCopy && (
            <div className="px-4 pt-3">
              <SystemMessage
                variant="action"
                fill
                cta={{ label: "Got it", onClick: () => setShowCopy(false) }}
              >
                {status.copy || SHARED_BRAIN_COPY}
              </SystemMessage>
            </div>
          )}
          <SourceChips
            sources={sources.data ?? []}
            canDelete={canAllocate}
            onDelete={(sourceId) => mutations.deleteSource.mutate(sourceId)}
          />
          {error && (
            <div className="px-4">
              <SystemMessage variant="error" fill>
                {error.message}
              </SystemMessage>
            </div>
          )}
          <BrainMessageList
            messages={messages}
            sending={sending}
            people={people}
            jars={jars}
            currencySymbol={currencySymbol}
            canEdit={canEdit}
            canAllocate={canAllocate}
            confirming={confirming}
            resolutions={resolutions}
            votedMessageIds={votedMessageIds}
            onConfirmFacts={(proposalId, factIds, overlays) =>
              mutations.confirmFacts.mutate(
                { ...(asUuid(proposalId) ? { proposalId } : {}), factIds, overlays },
                {
                  onSuccess: (result) =>
                    rememberResolution({
                      proposalId,
                      kind: "entries",
                      outcome: "confirmed",
                      summary: result.summary,
                    }),
                },
              )
            }
            onSkipFacts={(proposalId, factIds) =>
              mutations.dismissFacts.mutate(
                { ...(asUuid(proposalId) ? { proposalId } : {}), factIds },
                {
                  onSuccess: (result) =>
                    rememberResolution({
                      proposalId,
                      kind: "entries",
                      outcome: "skipped",
                      summary: result.summary,
                    }),
                },
              )
            }
            onConfirmAllocation={(proposalId, payload) =>
              mutations.confirmAllocation.mutate(
                { ...(asUuid(proposalId) ? { proposalId } : {}), ...payload },
                {
                  onSuccess: (result) =>
                    rememberResolution({
                      proposalId,
                      kind: "allocate",
                      outcome: "confirmed",
                      summary: result.summary,
                    }),
                },
              )
            }
            onSkipAllocation={(proposalId) => {
              const id = asUuid(proposalId);
              if (!id) {
                rememberResolution({
                  proposalId,
                  kind: "allocate",
                  outcome: "skipped",
                  summary: "Skipped the move.",
                });
                return;
              }
              mutations.skipProposal.mutate(
                { proposalId: id, kind: "allocate", summary: "Skipped the move." },
                {
                  onSuccess: (result) =>
                    rememberResolution({
                      proposalId: id,
                      kind: "allocate",
                      outcome: "skipped",
                      summary: result.summary,
                    }),
                },
              );
            }}
            onConfirmChange={(proposalId, name, output) => {
              const after = output["after"];
              const afterRec =
                after && typeof after === "object" && !Array.isArray(after)
                  ? (after as Record<string, unknown>)
                  : {};
              const kindMap: Record<string, Exclude<ProposalKind, "entries" | "allocate">> = {
                propose_edit_entry: "edit_entry",
                propose_delete_entry: "delete_entry",
                propose_edit_repeat: "edit_repeat",
                propose_create_repeat: "create_repeat",
                propose_cancel_repeat: "cancel_repeat",
              };
              const kind = kindMap[name];
              const id = asUuid(proposalId);
              if (!kind || !id) return;
              const amountMajor =
                asNumber(afterRec["amount_major"]) ?? asNumber(output["amount_major"]);
              mutations.confirmChange.mutate(
                {
                  proposalId: id,
                  kind,
                  entryId: asString(output["entry_id"]),
                  ruleId: asString(output["rule_id"]),
                  potIdForWrite: asString(output["pot_id"]),
                  direction:
                    asString(output["direction"]) === "in" ||
                    asString(afterRec["direction"]) === "in"
                      ? "in"
                      : asString(output["direction"]) === "out" ||
                          asString(afterRec["direction"]) === "out"
                        ? "out"
                        : undefined,
                  ...(amountMajor !== undefined ? { amountMajor } : {}),
                  entryDate: asString(afterRec["entry_date"]) ?? asString(output["entry_date"]),
                  nextDate: asString(afterRec["next_date"]),
                  note:
                    afterRec["note"] === null
                      ? null
                      : (asString(afterRec["note"]) ?? asString(output["note"])),
                  personId: asString(afterRec["person_id"]) ?? asString(output["person_id"]),
                  frequency: asString(afterRec["frequency"]) ?? asString(output["frequency"]),
                  paused: asBool(afterRec["paused"]),
                  endDate: output["end_date"] === null ? null : asString(output["end_date"]),
                  summary: asString(output["summary"]),
                },
                {
                  onSuccess: (result) =>
                    rememberResolution({
                      proposalId,
                      kind,
                      outcome: "confirmed",
                      summary: result.summary,
                    }),
                },
              );
            }}
            onSkipChange={(proposalId, kind, summary) => {
              const id = asUuid(proposalId);
              if (!id) {
                rememberResolution({ proposalId, kind, outcome: "skipped", summary });
                return;
              }
              mutations.skipProposal.mutate(
                { proposalId: id, kind, summary },
                {
                  onSuccess: (result) =>
                    rememberResolution({
                      proposalId,
                      kind,
                      outcome: "skipped",
                      summary: result.summary,
                    }),
                },
              );
            }}
            onFeedback={(messageId, vote) => {
              if (!threadId) return;
              mutations.setFeedback.mutate({ threadId, messageId, vote });
            }}
            onSuggest={(text) =>
              void sendMessage({ text, metadata: { createdAt: new Date().toISOString() } })
            }
            onRetry={() => void regenerate()}
            onStop={() => void stop()}
          />
          <BrainComposer
            disabled={!threadId}
            sending={sending}
            onSend={(text) =>
              void sendMessage({ text, metadata: { createdAt: new Date().toISOString() } })
            }
            onStop={() => void stop()}
          />
          <FileUploadContent>
            <div className="border-glass-border bg-card rounded-2xl border px-6 py-5 text-center shadow-lg">
              <p className="font-display text-base font-semibold">Drop it on the jar</p>
              <p className="text-muted-foreground mt-1 text-sm">
                Statements, receipts, CSV, or a photo of a bill.
              </p>
            </div>
          </FileUploadContent>
        </FileUpload>
      </motion.div>
    </Drawer>
  );
}
