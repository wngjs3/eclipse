"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage, Keyword } from "@/lib/reader/types";
import { api, streamAi } from "./client-api";
import { engineFor, type ReaderSettings } from "./settings";
import { stripSources } from "./sources";

// These hooks live in the reader (not inside a tab), so generation keeps going while
// the user switches tabs, closes the panel or moves it to the bottom.

export type SectionId = "keywords" | "tldr" | "summary";

function parseKeywords(text: string): Keyword[] | null {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const arr = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((k): k is Keyword => typeof k === "object" && k !== null && typeof (k as Keyword).term === "string")
      .map((k) => ({ term: k.term.trim(), definition: String(k.definition ?? "").trim() }))
      .filter((k) => k.term);
  } catch {
    return null;
  }
}

/** Keyword dictionary, 3-line summary and detailed summary; generated automatically the first time. */
export function useSummary(paperId: string, settings: ReaderSettings, textReady: boolean) {
  const [keywords, setKeywords] = useState<Keyword[] | null>(null);
  const [tldr, setTldr] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<Record<SectionId, boolean>>({ keywords: false, tldr: false, summary: false });
  const [errors, setErrors] = useState<Partial<Record<SectionId, string>>>({});
  const aborts = useRef<Partial<Record<SectionId, AbortController>>>({});
  const settingsRef = useRef(settings);
  const autoStarted = useRef(false);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    Promise.all([
      api.getDoc<Keyword[]>(paperId, "keywords").then((k) => setKeywords(Array.isArray(k) && k.length ? k : null)),
      api.getDoc<{ text: string }>(paperId, "tldr").then((t) => setTldr(t?.text || null)),
      api.getData.summary(paperId).then((r) => setSummary(r.summary || null)),
    ])
      .catch(() => undefined)
      .finally(() => setLoaded(true));
    const current = aborts.current;
    return () => Object.values(current).forEach((a) => a?.abort());
  }, [paperId]);

  const run = useCallback(
    async (section: SectionId) => {
      aborts.current[section]?.abort();
      const ac = new AbortController();
      aborts.current[section] = ac;
      setBusy((b) => ({ ...b, [section]: true }));
      setErrors((e) => ({ ...e, [section]: undefined }));
      if (section === "tldr") setTldr("");
      if (section === "summary") setSummary("");
      const s = settingsRef.current;
      try {
        const full = await streamAi(
          { ...engineFor(s), task: section, paperId, lang: s.lang },
          (t) => {
            if (section === "tldr") setTldr(t);
            if (section === "summary") setSummary(t);
          },
          ac.signal,
        );
        if (full.includes("[오류]")) throw new Error(full.replace(/[\s\S]*\[오류\]/, "").trim());
        if (section === "keywords") {
          const k = parseKeywords(full);
          if (!k?.length) throw new Error("키워드를 정리하지 못했어요. 다시 생성해 주세요.");
          setKeywords(k);
          await api.putDoc(paperId, "keywords", k);
        } else if (section === "tldr") await api.putDoc(paperId, "tldr", { text: full.trim() });
        else await api.putData(paperId, "summary", { summary: full });
      } catch (e) {
        if (!ac.signal.aborted) setErrors((er) => ({ ...er, [section]: (e as Error).message }));
        if (section === "tldr") setTldr((t) => t || null);
        if (section === "summary") setSummary((t) => t || null);
      } finally {
        setBusy((b) => ({ ...b, [section]: false }));
      }
    },
    [paperId],
  );

  const stop = useCallback((section: SectionId) => aborts.current[section]?.abort(), []);

  // Auto-generate whatever is missing once the paper text is ready (first open only).
  useEffect(() => {
    if (!textReady || !loaded || autoStarted.current) return;
    autoStarted.current = true;
    const missing: SectionId[] = [];
    if (!keywords?.length) missing.push("keywords");
    if (!tldr) missing.push("tldr");
    if (!summary) missing.push("summary");
    const t = setTimeout(() => missing.forEach((s) => void run(s)), 0);
    return () => clearTimeout(t);
  }, [textReady, loaded, keywords, tldr, summary, run]);

  return { keywords, tldr, summary, loaded, busy, errors, run, stop };
}

export type SummaryState = ReturnType<typeof useSummary>;

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
}

const newThread = (): ChatThread => ({ id: crypto.randomUUID(), title: "새 토론", messages: [], createdAt: new Date().toISOString() });

/** Paper discussions (several threads); streaming continues while other tabs are open. */
export function useChat(paperId: string, settings: ReaderSettings) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const threadsRef = useRef<ChatThread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [refPapers, setRefPapers] = useState<{ id: string; title: string }[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const commit = useCallback(
    (next: ChatThread[], persist = true) => {
      threadsRef.current = next;
      setThreads(next);
      if (persist) void api.putDoc(paperId, "chats", { threads: next }).catch(() => undefined);
    },
    [paperId],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const doc = await api.getDoc<{ threads: ChatThread[] }>(paperId, "chats").catch(() => null);
      let list = doc?.threads ?? [];
      if (!doc) {
        // Older versions kept one conversation in chat.json.
        const old = await api.getData.chat(paperId).catch(() => [] as ChatMessage[]);
        if (old.length) list = [{ ...newThread(), title: old.find((m) => m.role === "user")?.content.slice(0, 40) ?? "토론", messages: old }];
      }
      if (!alive) return;
      if (list.length === 0) list = [newThread()];
      threadsRef.current = list;
      setThreads(list);
      setActiveId(list[list.length - 1].id);
    })();
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, [paperId]);

  const active = threads.find((t) => t.id === activeId) ?? threads[threads.length - 1] ?? null;
  const messages = active?.messages ?? [];

  const setThreadMessages = (tid: string, msgs: ChatMessage[], persist: boolean) => {
    commit(
      threadsRef.current.map((t) =>
        t.id === tid
          ? { ...t, messages: msgs, title: t.title === "새 토론" && msgs[0] ? msgs[0].content.replace(/\s+/g, " ").slice(0, 40) : t.title }
          : t,
      ),
      persist,
    );
  };

  /** Sends `question`, optionally replacing the conversation from message index `from` (edit). */
  const send = useCallback(
    async (question: string, page: number, from?: number) => {
      const q = question.trim();
      const thread = threadsRef.current.find((t) => t.id === (activeId ?? "")) ?? threadsRef.current[threadsRef.current.length - 1];
      if (!q || busy || !thread) return;
      const now = new Date().toISOString();
      const prior = from === undefined ? thread.messages : thread.messages.slice(0, from);
      const history = prior.map(({ role, content }) => ({ role, content: stripSources(content) }));
      const base: ChatMessage[] = [...prior, { role: "user", content: q, createdAt: now }];
      setThreadMessages(thread.id, [...base, { role: "assistant", content: "", createdAt: now }], false);
      setInput("");
      setBusy(true);
      setStartedAt(Date.now());
      const ac = new AbortController();
      abortRef.current = ac;
      const s = settingsRef.current;
      let answer = "";
      try {
        answer = await streamAi(
          {
            ...engineFor(s),
            task: "chat",
            paperId,
            page,
            question: q,
            history,
            lang: s.lang,
            refPaperIds: refPapers.map((r) => r.id),
          },
          (t) => {
            answer = t;
            setThreadMessages(thread.id, [...base, { role: "assistant", content: t, createdAt: now }], false);
          },
          ac.signal,
        );
      } catch (e) {
        if (!ac.signal.aborted) answer = `[오류] ${(e as Error).message}`;
      } finally {
        setBusy(false);
        setStartedAt(null);
        setThreadMessages(thread.id, [...base, { role: "assistant", content: answer || "(중지됨)", createdAt: now }], true);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setThreadMessages only uses refs
    [busy, activeId, paperId, refPapers],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const createThread = useCallback(() => {
    const cur = threadsRef.current;
    const last = cur[cur.length - 1];
    if (last && last.messages.length === 0) return setActiveId(last.id);
    const t = newThread();
    commit([...cur, t]);
    setActiveId(t.id);
  }, [commit]);
  const deleteThread = useCallback(
    (tid: string) => {
      let next = threadsRef.current.filter((t) => t.id !== tid);
      if (next.length === 0) next = [newThread()];
      commit(next);
      setActiveId(next[next.length - 1].id);
    },
    [commit],
  );

  return {
    threads,
    active,
    setActiveId,
    createThread,
    deleteThread,
    messages,
    input,
    setInput,
    busy,
    startedAt,
    send,
    stop,
    refPapers,
    setRefPapers,
  };
}

export type ChatState = ReturnType<typeof useChat>;
