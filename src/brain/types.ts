/**
 * Client-safe brain types. Values from this module may be imported from routes
 * and components. Keep server clients and node builtins out.
 */

export type BrainFactStatus = "pending" | "booking" | "booked" | "dismissed";
export type BrainFactKind = "upload" | "chat";
export type BrainSourceStatus = "queued" | "extracting" | "ready" | "failed";
export type BrainIndexStatus = "pending" | "ready" | "failed";

export type BrainStatus = { enabled: false } | { enabled: true; brainId: string; potId: string };
