"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage, Keyword } from "@/lib/reader/types";
import { api, streamAi } from "./client-api";
import { engineFor, type ReaderSettings } from "./settings";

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

/** Paper chat; streaming continues while other tabs are open. */
export function useChat(paperId: string, settings: ReaderSettings) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    api.getData.chat(paperId).then(setMessages).catch(() => undefined);
    return () => abortRef.current?.abort();
  }, [paperId]);

  const send = useCallback(
    async (question: string, page: number) => {
      const q = question.trim();
      if (!q || busy) return;
      const now = new Date().toISOString();
      const history = messages.map(({ role, content }) => ({ role, content }));
      const base: ChatMessage[] = [...messages, { role: "user", content: q, createdAt: now }];
      setMessages([...base, { role: "assistant", content: "", createdAt: now }]);
      setInput("");
      setBusy(true);
      const ac = new AbortController();
      abortRef.current = ac;
      const s = settingsRef.current;
      let answer = "";
      try {
        answer = await streamAi(
          { ...engineFor(s), task: "chat", paperId, page, question: q, history, lang: s.lang },
          (t) => {
            answer = t;
            setMessages([...base, { role: "assistant", content: t, createdAt: now }]);
          },
          ac.signal,
        );
      } catch (e) {
        if (!ac.signal.aborted) answer = `[오류] ${(e as Error).message}`;
      } finally {
        setBusy(false);
        const final: ChatMessage[] = [...base, { role: "assistant", content: answer || "(중지됨)", createdAt: now }];
        setMessages(final);
        void api.putData(paperId, "chat", final).catch(() => undefined);
      }
    },
    [busy, messages, paperId],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const clear = useCallback(() => {
    setMessages([]);
    void api.putData(paperId, "chat", []);
  }, [paperId]);

  return { messages, input, setInput, busy, send, stop, clear };
}

export type ChatState = ReturnType<typeof useChat>;
