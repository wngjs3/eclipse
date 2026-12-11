"use client";

import type {
  AiRequest,
  ChatMessage,
  ConnectState,
  ExplanationEntry,
  PaperLookup,
  PaperMeta,
  Provider,
  ReferenceList,
} from "@/lib/reader/types";

export type DocKind = "highlights" | "references" | "keywords" | "tldr" | "refsummaries" | "autohl" | "note" | "drawings" | "related" | "chats";

/** A paper's BibTeX as the API returns it. */
export interface BibEntry {
  bibtex: string; // what to copy: your edit, else the styled entry
  styled: string;
  original: string | null;
  edited: boolean;
  source: "dblp" | "doi" | "arxiv" | "semanticscholar" | "metadata";
  kind: "conference" | "journal" | "arxiv" | "openreview" | "web";
  doi: string | null;
  complete?: boolean;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  listPapers: () => fetch("/api/papers", { cache: "no-store" }).then((r) => json<PaperMeta[]>(r)),
  citations: () =>
    fetch("/api/papers/citations", { cache: "no-store" }).then((r) =>
      json<{ counts: Record<string, number | null>; remaining: number }>(r),
    ),
  bibtex: (id: string, refresh = false) =>
    fetch(`/api/papers/${id}/bibtex${refresh ? "?refresh=1" : ""}`, { cache: "no-store" }).then((r) => json<BibEntry>(r)),
  searchText: (q: string) =>
    fetch(`/api/search?q=${encodeURIComponent(q)}`, { cache: "no-store" }).then((r) =>
      json<{ hits: { id: string; page: number; count: number; snippet: string }[] }>(r),
    ),
  exportBib: (ids: string[]) =>
    fetch("/api/bib", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids }),
    }).then((r) => json<{ bib: string; count: number; missing: number; libraryFile: string }>(r)),
  saveBibtex: (id: string, bibtex: string | null) =>
    fetch(`/api/papers/${id}/bibtex`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bibtex }),
    }).then((r) => json<BibEntry>(r)),
  getPaper: (id: string) => fetch(`/api/papers/${id}`, { cache: "no-store" }).then((r) => json<PaperMeta>(r)),
  uploadPaper: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return fetch("/api/papers", { method: "POST", body: form }).then((r) => json<PaperMeta>(r));
  },
  importUrl: (url: string) =>
    fetch("/api/papers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    }).then((r) => json<PaperMeta>(r)),
  updatePaper: (id: string, patch: Partial<PaperMeta>) =>
    fetch(`/api/papers/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).then((r) => json<PaperMeta>(r)),
  deletePaper: async (id: string) => {
    const r = await fetch(`/api/papers/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
  pdfUrl: (id: string) => `/api/papers/${id}/pdf`,
  getData: {
    text: (id: string) => fetch(`/api/papers/${id}/data?kind=text`, { cache: "no-store" }).then((r) => json<string[]>(r)),
    summary: (id: string) =>
      fetch(`/api/papers/${id}/data?kind=summary`, { cache: "no-store" }).then((r) => json<{ summary: string | null }>(r)),
    chat: (id: string) => fetch(`/api/papers/${id}/data?kind=chat`, { cache: "no-store" }).then((r) => json<ChatMessage[]>(r)),
    explanations: (id: string) =>
      fetch(`/api/papers/${id}/data?kind=explanations`, { cache: "no-store" }).then((r) => json<ExplanationEntry[]>(r)),
    translations: (id: string) =>
      fetch(`/api/papers/${id}/data?kind=translations`, { cache: "no-store" }).then((r) =>
        json<Record<string, string>>(r),
      ),
  },
  putData: async (id: string, kind: "text" | "summary" | "chat" | "explanations" | "translations", body: unknown) => {
    const r = await fetch(`/api/papers/${id}/data?kind=${kind}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
  getDoc: <T>(id: string, kind: DocKind) =>
    fetch(`/api/papers/${id}/data?kind=${kind}`, { cache: "no-store" }).then((r) => json<T | null>(r)),
  putDoc: async (id: string, kind: DocKind, body: unknown) => {
    const r = await fetch(`/api/papers/${id}/data?kind=${kind}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
  references: (id: string, refresh = false) =>
    fetch(`/api/papers/${id}/references${refresh ? "?refresh=1" : ""}`, { cache: "no-store" }).then((r) =>
      json<ReferenceList>(r),
    ),
  lookup: (q: { arxiv?: string | null; doi?: string | null; title?: string | null }) => {
    const sp = new URLSearchParams();
    if (q.arxiv) sp.set("arxiv", q.arxiv);
    if (q.doi) sp.set("doi", q.doi);
    if (q.title) sp.set("title", q.title);
    return fetch(`/api/lookup?${sp}`).then((r) => json<PaperLookup>(r));
  },
  folders: () => fetch("/api/folders", { cache: "no-store" }).then((r) => json<string[]>(r)),
  folderAction: (action: "create" | "rename" | "delete", path: string, to?: string) =>
    fetch("/api/folders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, path, to }),
    }).then((r) => json<string[]>(r)),
  connect: (fresh = false) =>
    fetch(`/api/connect${fresh ? "?fresh=1" : ""}`, { cache: "no-store" }).then((r) => json<ConnectState>(r)),
  connectAction: (provider: Provider, action: "login" | "login-device" | "code" | "cancel" | "logout", code?: string) =>
    fetch("/api/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider, action, code }),
    }).then((r) => json<ConnectState>(r)),
};

/** Streams an AI answer; calls onText with the accumulated text. Resolves with the full text. */
export async function streamAi(req: AiRequest, onText: (full: string) => void, signal?: AbortSignal): Promise<string> {
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    onText(full);
  }
  full += decoder.decode();
  onText(full);
  if (full.includes("\n\n[오류] ") && full.trim().startsWith("[오류]")) throw new Error(full.replace("[오류] ", "").trim());
  return full;
}
