/**
 * xAI Files + Collections. Used only when a scan/xlsx needs chunks or when
 * search_documents first asks for a file. Default upload never calls this.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const FILES_URL = "https://api.x.ai/v1/files";
const SEARCH_URL = "https://api.x.ai/v1/documents/search";
const MGMT_URL = "https://management-api.x.ai/v1/collections";

export type SearchMatch = {
  file_id: string;
  chunk_content: string;
  page_number?: number | null;
  score?: number;
};

export type WrappedChunk = {
  type: "untrusted_document";
  filename: string;
  page: number | null;
  text: string;
};

function apiKey(): string {
  const key = process.env["XAI_API_KEY"];
  if (!key) throw new Error("XAI_API_KEY is not set.");
  return key;
}

function managementKey(): string {
  const key = process.env["XAI_MANAGEMENT_API_KEY"];
  if (!key) throw new Error("XAI_MANAGEMENT_API_KEY is not set.");
  return key;
}

export function collectionNameFor(potId: string): string {
  return `jar-brain:${potId}`;
}

export function wrapSearchMatches(
  matches: SearchMatch[],
  filenameByFileId: Record<string, string>,
): WrappedChunk[] {
  return matches.slice(0, 8).map((match) => ({
    type: "untrusted_document" as const,
    filename: filenameByFileId[match.file_id] ?? match.file_id,
    page: match.page_number ?? null,
    text: match.chunk_content,
  }));
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { raw: text.slice(0, 240) };
  }
}

export async function createCollection(name: string): Promise<string> {
  const response = await fetch(MGMT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${managementKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ collection_name: name }),
  });
  const body = await readJson(response);
  const id = typeof body["collection_id"] === "string" ? body["collection_id"] : "";
  if (!response.ok || !id) {
    throw new Error(`Couldn't create a collection (${response.status}).`);
  }
  return id;
}

export async function deleteCollection(collectionId: string): Promise<void> {
  const response = await fetch(`${MGMT_URL}/${collectionId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${managementKey()}` },
  });
  if (response.ok || response.status === 404) return;
  throw new Error(`Couldn't delete collection (${response.status}).`);
}

export async function uploadXaiFile(file: {
  name: string;
  type: string;
  bytes: Uint8Array;
}): Promise<string> {
  const form = new FormData();
  form.set("purpose", "assistants");
  const copy = new Uint8Array(file.bytes.byteLength);
  copy.set(file.bytes);
  form.set(
    "file",
    new Blob([copy.buffer], { type: file.type || "application/octet-stream" }),
    file.name,
  );
  const response = await fetch(FILES_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}` },
    body: form,
  });
  const body = await readJson(response);
  const id = typeof body["id"] === "string" ? body["id"] : "";
  if (!response.ok || !id) {
    throw new Error(`Couldn't upload the file to xAI (${response.status}).`);
  }
  return id;
}

export async function xaiFileExists(fileId: string): Promise<boolean> {
  const response = await fetch(`${FILES_URL}/${fileId}`, {
    headers: { Authorization: `Bearer ${apiKey()}` },
  });
  if (response.ok) return true;
  if (response.status === 404) return false;
  throw new Error(`Couldn't check that file (${response.status}).`);
}

export async function deleteXaiFile(fileId: string): Promise<void> {
  const response = await fetch(`${FILES_URL}/${fileId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${apiKey()}` },
  });
  if (response.ok || response.status === 404) return;
  throw new Error(`Couldn't delete xAI file (${response.status}).`);
}

export async function addDocumentToCollection(collectionId: string, fileId: string): Promise<void> {
  const response = await fetch(`${MGMT_URL}/${collectionId}/documents/${fileId}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${managementKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({}),
  });
  if (response.ok || response.status === 409) return;
  throw new Error(`Couldn't add the file to the collection (${response.status}).`);
}

export async function removeDocumentFromCollection(
  collectionId: string,
  fileId: string,
): Promise<void> {
  const response = await fetch(`${MGMT_URL}/${collectionId}/documents/${fileId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${managementKey()}` },
  });
  if (response.ok || response.status === 404) return;
  throw new Error(`Couldn't remove the file from the collection (${response.status}).`);
}

export async function getDocumentStatus(
  collectionId: string,
  fileId: string,
): Promise<{ status: string; error: string | null }> {
  const response = await fetch(`${MGMT_URL}/${collectionId}/documents/${fileId}`, {
    headers: { Authorization: `Bearer ${managementKey()}` },
  });
  const body = await readJson(response);
  if (response.status === 404) return { status: "DOCUMENT_STATUS_UNKNOWN", error: null };
  if (!response.ok) throw new Error(`Couldn't read document status (${response.status}).`);
  const status = typeof body["status"] === "string" ? body["status"] : "DOCUMENT_STATUS_UNKNOWN";
  const error =
    typeof body["error_message"] === "string" && body["error_message"]
      ? body["error_message"]
      : null;
  return { status, error };
}

export async function searchDocuments(input: {
  query: string;
  collectionIds: string[];
  limit?: number;
}): Promise<SearchMatch[]> {
  if (input.collectionIds.length === 0) return [];
  const response = await fetch(SEARCH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: input.query,
      source: { collection_ids: input.collectionIds },
      retrieval_mode: { type: "hybrid" },
      limit: input.limit ?? 8,
    }),
  });
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(`Document search failed (${response.status}).`);
  }
  const matches = body["matches"];
  if (!Array.isArray(matches)) return [];
  return matches.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const rec = row as Record<string, unknown>;
    if (typeof rec["file_id"] !== "string" || typeof rec["chunk_content"] !== "string") return [];
    const match: SearchMatch = {
      file_id: rec["file_id"],
      chunk_content: rec["chunk_content"],
      page_number: typeof rec["page_number"] === "number" ? rec["page_number"] : null,
    };
    if (typeof rec["score"] === "number") match.score = rec["score"];
    return [match];
  });
}

export async function ensureBrainCollection(brain: {
  id: string;
  pot_id: string;
  xai_collection_id: string | null;
}): Promise<string> {
  if (brain.xai_collection_id) return brain.xai_collection_id;
  const collectionId = await createCollection(collectionNameFor(brain.pot_id));
  const { error } = await supabaseAdmin
    .from("jar_brains")
    .update({ xai_collection_id: collectionId })
    .eq("id", brain.id);
  if (error) throw new Error("Couldn't save the collection id.");
  brain.xai_collection_id = collectionId;
  return collectionId;
}

export async function recreateBrainCollection(brain: {
  id: string;
  pot_id: string;
  xai_collection_id: string | null;
}): Promise<string | null> {
  if (brain.xai_collection_id) {
    try {
      await deleteCollection(brain.xai_collection_id);
    } catch {
      // Sweep anyway. Orphaned collections still bill.
    }
  }
  try {
    const collectionId = await createCollection(collectionNameFor(brain.pot_id));
    await supabaseAdmin
      .from("jar_brains")
      .update({ xai_collection_id: collectionId })
      .eq("id", brain.id);
    brain.xai_collection_id = collectionId;
    return collectionId;
  } catch {
    await supabaseAdmin.from("jar_brains").update({ xai_collection_id: null }).eq("id", brain.id);
    brain.xai_collection_id = null;
    return null;
  }
}
