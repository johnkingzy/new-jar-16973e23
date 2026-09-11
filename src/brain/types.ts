/**
 * Client-safe brain types. Values from this module may be imported from routes
 * and components. Keep server clients and node builtins out.
 */
import type { Json } from "@/integrations/supabase/types";

export type BrainFactStatus = "pending" | "booking" | "booked" | "dismissed";
export type BrainFactKind = "upload" | "chat";
export type BrainSourceStatus = "queued" | "extracting" | "ready" | "failed";
export type BrainIndexStatus = "pending" | "ready" | "failed";

export const SHARED_BRAIN_COPY =
  "Anyone signed in on this jar can read these chats, the uploads, and pending rows.";

export type BrainStatus =
  | { enabled: false }
  | {
      enabled: true;
      brainId: string;
      potId: string;
      pendingFacts: number;
      copy: string;
    };

export type BrainThreadSummary = {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BrainFeedbackVote = "helpful" | "not_helpful";

export type BrainMessageFeedback = {
  messageId: string;
  clientMessageId: string | null;
  vote: BrainFeedbackVote;
};

export type BrainMessageRow = {
  id: string;
  threadId: string;
  userId: string | null;
  clientMessageId: string | null;
  role: "user" | "assistant" | "system";
  parts: Json;
  createdAt: string;
};

export type BrainSourceSummary = {
  id: string;
  filename: string;
  mime: string;
  byteSize: number;
  status: BrainSourceStatus;
  indexStatus: BrainIndexStatus;
  factCount: number;
  truncated: boolean;
  error: string | null;
  createdAt: string;
};
