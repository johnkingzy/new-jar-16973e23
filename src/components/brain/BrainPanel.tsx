import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Drawer, Grid, Select, Space, Typography } from "antd";
import { DefaultChatTransport } from "ai";
import { useChat } from "@ai-sdk/react";
import { motion, useReducedMotion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { SHARED_BRAIN_COPY, type BrainStatus } from "@/brain/types";
import { FileUpload, FileUploadContent } from "@/components/prompt-kit/file-upload";
import { SystemMessage } from "@/components/prompt-kit/system-message";
import {
  authHeaders,
  kickIngest,
  uploadBrainFile,
  useBrainMessages,
  useBrainMutations,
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

function toUiMessages(
  rows: { id: string; clientMessageId: string | null; role: string; parts: unknown }[],
): UIMessage[] {
  return rows.map((row) => ({
    id: row.clientMessageId ?? row.id,
    role: row.role === "assistant" || row.role === "system" ? row.role : "user",
    parts: Array.isArray(row.parts)
      ? (row.parts as UIMessage["parts"])
      : [{ type: "text", text: "" }],
  }));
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
  const creatingRef = useRef(false);
  const hydratedThread = useRef<string | null>(null);
  const threads = useBrainThreads(token, potId, open);
  const sources = useBrainSources(token, potId, open);
  const history = useBrainMessages(token, potId, threadId, open);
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
    stop,
    status: chatStatus,
    error,
  } = useChat({
    id: threadId ?? "pending",
    transport,
    onError: (err) => notify.fail(err.message),
    onFinish: () => {
      void queryClient.invalidateQueries({ queryKey: ["brain"] });
    },
  });

  useEffect(() => {
    if (!threadId || !history.isSuccess || !history.data) return;
    if (hydratedThread.current === threadId) return;
    if (chatStatus === "streaming" || chatStatus === "submitted") return;
    // History can lag a turn we already streamed. Don't clobber it.
    if (messages.length > 0 && history.data.length < messages.length) {
      hydratedThread.current = threadId;
      return;
    }
    hydratedThread.current = threadId;
    setMessages(toUiMessages(history.data));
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
  const confirming = mutations.confirmFacts.isPending || mutations.confirmAllocation.isPending;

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
        <div className="min-w-0">
          <div className="truncate font-display text-base font-bold">{jarName}</div>
          <Typography.Text type="secondary" className="text-xs">
            Ask the jar
          </Typography.Text>
        </div>
      }
      extra={
        <Space>
          <Select
            size="small"
            className="min-w-28"
            value={threadId ?? undefined}
            onChange={(value) => setThreadId(value ?? null)}
            options={(threads.data ?? []).map((row, i) => ({
              value: row.id,
              label: row.title || (i === 0 ? "Latest" : "Earlier"),
            }))}
          />
          <Button
            size="small"
            aria-label="New conversation"
            onClick={() =>
              createThread(undefined, {
                onSuccess: (thread) => setThreadId(thread.id),
              })
            }
          >
            New conversation
          </Button>
        </Space>
      }
    >
      <motion.div
        className="brain-panel"
        initial={reduce ? false : { y: desktop ? 0 : 18, opacity: 0.72 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
      >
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
            onConfirmFacts={(factIds, overlays) =>
              mutations.confirmFacts.mutate({ factIds, overlays })
            }
            onSkipFacts={(factIds) => mutations.dismissFacts.mutate(factIds)}
            onConfirmAllocation={(payload) => mutations.confirmAllocation.mutate(payload)}
            onSuggest={(text) => void sendMessage({ text })}
            onStop={() => void stop()}
          />
          <BrainComposer
            disabled={!threadId}
            sending={sending}
            onSend={(text) => void sendMessage({ text })}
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
