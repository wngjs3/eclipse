"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, streamAi } from "./client-api";
import { engineFor, type ReaderSettings } from "./settings";

export type AutoKind = "novelty" | "method" | "result";
export interface AutoPick {
  k: AutoKind;
  s: string;
  why: string;
}

export interface AutoRects extends AutoPick {
  rects: { x: number; y: number; w: number; h: number }[];
}

export const AUTO_STYLE: Record<AutoKind, { label: string; fill: string; dot: string }> = {
  novelty: { label: "새로움", fill: "rgb(252 211 77 / 0.42)", dot: "#f59e0b" },
  method: { label: "방법", fill: "rgb(125 211 252 / 0.42)", dot: "#0ea5e9" },
  result: { label: "결과", fill: "rgb(110 231 183 / 0.45)", dot: "#10b981" },
};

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
        const next = { ...picksRef.current, [page]: parsePicks(full) };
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

  return { picks, busy, loaded, request, regenerate, stop };
}
