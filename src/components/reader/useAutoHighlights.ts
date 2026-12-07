"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, streamAi } from "./client-api";
import { engineFor, type AutoHighlightSet, type ReaderSettings } from "./settings";

export type AutoKind = "novelty" | "method" | "result";
export interface AutoPick {
  k: AutoKind;
  s: string;
  why: string;
  at?: string; // when it was generated
}

export interface AutoRects extends AutoPick {
  rects: { x: number; y: number; w: number; h: number }[];
}

/** Categories: 독창성 (red), 방법 (green), 결과 (purple). `rgb` is used at different strengths per colour set. */
export const AUTO_STYLE: Record<AutoKind, { label: string; rgb: string; fill: string; dot: string }> = {
  novelty: { label: "독창성", rgb: "248 113 113", fill: "rgb(248 113 113 / 0.32)", dot: "#f87171" },
  method: { label: "방법", rgb: "74 222 128", fill: "rgb(74 222 128 / 0.34)", dot: "#4ade80" },
  result: { label: "결과", rgb: "167 139 250", fill: "rgb(167 139 250 / 0.34)", dot: "#a78bfa" },
};

export const AUTO_SETS: { id: AutoHighlightSet; label: string }[] = [
  { id: "basic", label: "기본" },
  { id: "spread", label: "진한 형광펜" },
  { id: "stroke", label: "밑줄" },
];

/** Box of an AI highlight on one text line (fractions of the line box), per colour set. */
export function autoLineStyle(kind: AutoKind, set: AutoHighlightSet): { top: number; height: number; background: string } {
  const c = AUTO_STYLE[kind].rgb;
  if (set === "basic") return { top: 0, height: 1, background: `rgb(${c} / 0.2)` };
  if (set === "stroke") return { top: 0.9, height: 0.13, background: `rgb(${c} / 0.95)` };
  return { top: 0.5, height: 0.5, background: `rgb(${c} / 0.48)` };
}

/** Same look for translated text (inline CSS). */
export function autoTextStyle(kind: AutoKind, set: AutoHighlightSet): React.CSSProperties {
  const c = AUTO_STYLE[kind].rgb;
  if (set === "basic") return { backgroundColor: `rgb(${c} / 0.2)` };
  if (set === "stroke")
    return { textDecorationLine: "underline", textDecorationColor: `rgb(${c})`, textDecorationThickness: "2px", textUnderlineOffset: "3px" };
  return { backgroundImage: `linear-gradient(transparent 52%, rgb(${c} / 0.48) 52%)` };
}

function parsePicks(text: string): AutoPick[] {
  const out: AutoPick[] = [];
  for (const line of text.split("\n")) {
    const l = line.trim();
    if (!l.startsWith("{")) continue;
    try {
      const o = JSON.parse(l) as Partial<AutoPick>;
      if ((o.k === "novelty" || o.k === "method" || o.k === "result") && typeof o.s === "string" && o.s.length > 8) {
        out.push({ k: o.k, s: o.s, why: String(o.why ?? "") });
      }
    } catch {
      /* ignore malformed line */
    }
  }
  return out;
}

const CONCURRENCY = 2;

/** AI auto highlight: key sentences per page, generated as pages come into view, saved per paper. */
export function useAutoHighlights(paperId: string, settings: ReaderSettings) {
  const [picks, setPicks] = useState<Record<number, AutoPick[]>>({});
  const picksRef = useRef<Record<number, AutoPick[]>>({});
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef(settings);
  const failed = useRef(new Set<number>());
  const queue = useRef<number[]>([]);
  const running = useRef(new Set<number>());
  const generation = useRef(0);
  const pumpRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    api
      .getDoc<Record<number, AutoPick[]>>(paperId, "autohl")
      .then((d) => {
        picksRef.current = d ?? {};
        setPicks(d ?? {});
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [paperId]);

  const run = useCallback(
    async (page: number) => {
      const gen = generation.current;
      running.current.add(page);
      setBusy(new Set(running.current));
      const s = settingsRef.current;
      try {
        const full = await streamAi({ ...engineFor(s), task: "auto-highlight", paperId, page, lang: s.lang }, () => undefined);
        if (full.includes("[오류]")) throw new Error(full);
        if (gen !== generation.current) return;
        const at = new Date().toISOString();
        const next = { ...picksRef.current, [page]: parsePicks(full).map((x) => ({ ...x, at })) };
        picksRef.current = next;
        setPicks(next);
        await api.putDoc(paperId, "autohl", next).catch(() => undefined);
      } catch {
        failed.current.add(page);
      } finally {
        running.current.delete(page);
        setBusy(new Set(running.current));
      }
    },
    [paperId],
  );

  const pump = useCallback(() => {
    while (running.current.size < CONCURRENCY && queue.current.length > 0) {
      const page = queue.current.shift()!;
      if (picksRef.current[page] || running.current.has(page)) continue;
      void run(page).then(() => pumpRef.current());
    }
  }, [run]);
  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  /** Queue pages (most urgent first); pages already done, running or failed are skipped. */
  const request = useCallback(
    (pages: number[], front = true) => {
      const fresh = pages.filter(
        (p) => p > 0 && !picksRef.current[p] && !running.current.has(p) && !failed.current.has(p),
      );
      if (fresh.length === 0) return;
      const rest = queue.current.filter((p) => !fresh.includes(p));
      queue.current = front ? [...fresh, ...rest] : [...rest, ...fresh];
      pump();
    },
    [pump],
  );

  const regenerate = useCallback(async () => {
    generation.current++;
    picksRef.current = {};
    failed.current.clear();
    queue.current = [];
    setPicks({});
    await api.putDoc(paperId, "autohl", {}).catch(() => undefined);
  }, [paperId]);

  const stop = useCallback(() => {
    queue.current = [];
  }, []);

  /** Removes one AI highlight (the reader deleted it). */
  const remove = useCallback(
    (page: number, s: string) => {
      const next = { ...picksRef.current, [page]: (picksRef.current[page] ?? []).filter((x) => x.s !== s) };
      picksRef.current = next;
      setPicks(next);
      void api.putDoc(paperId, "autohl", next).catch(() => undefined);
    },
    [paperId],
  );

  return { picks, busy, loaded, request, regenerate, stop, remove };
}
