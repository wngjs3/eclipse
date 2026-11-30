"use client";

import { api } from "./client-api";

/** One cited passage: answer marker [n] → page p, verbatim quote q. */
export interface Source {
  n: number;
  p: number;
  q: string;
}

const OPEN = "<sources>";

/** Splits an answer into its visible body and the trailing <sources> block (hidden while streaming too). */
export function splitSources(text: string): { body: string; sources: Map<number, Source> } {
  const sources = new Map<number, Source>();
  let cut = text.indexOf(OPEN);
  if (cut < 0) {
    // While streaming, hide a partially written "<sour".
    const lt = text.lastIndexOf("<");
    if (lt >= 0 && text.length - lt < OPEN.length && OPEN.startsWith(text.slice(lt))) cut = lt;
  } else {
    const end = text.indexOf("</sources>", cut);
    for (const line of text.slice(cut + OPEN.length, end < 0 ? undefined : end).split("\n")) {
      const l = line.trim().replace(/,$/, "");
      if (!l.startsWith("{")) continue;
      try {
        const o = JSON.parse(l) as Partial<Source>;
        const n = Number(o.n);
        const p = Number(o.p);
        if (n > 0 && p > 0 && typeof o.q === "string") sources.set(n, { n, p, q: o.q });
      } catch {
        /* partial line */
      }
    }
  }
  let body = cut < 0 ? text : text.slice(0, cut);
  body = body.replace(/\n```[a-z]*\s*$/i, "").trimEnd();
  return { body, sources };
}

/** Removes the sources block (for chat history sent back to the model, and for copying). */
export const stripSources = (text: string) => splitSources(text).body;

// ---------- finding the quoted sentence in the paper text ----------

const textCache = new Map<string, Promise<string[]>>();
const norm = (s: string) =>
  s
    .replace(/([a-z])-\s+([a-z])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Sentences of a page; short lines without end punctuation (headings, captions' labels) stand alone. */
const sentencesOf = (page: string) => {
  const lines = page.replace(/([a-z])-\n([a-z])/g, "$1$2").split("\n");
  const blocks: string[] = [];
  let cur = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // "3 Experiments", "4.2 Ablation Study", "Related Work": short, no end punctuation, numbered or Title Case.
    const heading =
      line.length < 70 &&
      !/[.!?:;,]$/.test(line) &&
      line.split(/\s+/).length <= 8 &&
      /^(\d+(\.\d+)*\.?\s+[A-Z]|[A-Z][A-Za-z-]+(\s+[A-Z][A-Za-z-]+){0,6}$)/.test(line);
    if (heading) {
      if (cur) blocks.push(cur);
      blocks.push(line);
      cur = "";
    } else cur = cur ? `${cur} ${line}` : line;
  }
  if (cur) blocks.push(cur);
  return blocks
    .flatMap((b) => b.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z0-9(["“])/))
    .map((s) => s.trim())
    .filter(Boolean);
};

/**
 * The sentence in the paper that a source quote comes from, with its number counted from the start
 * of the paper ("10페이지 · 문장 273"). Falls back to the best word overlap on that page.
 */
export async function resolveSource(paperId: string, src: Source): Promise<{ page: number; sentence: string; index: number | null }> {
  let p = textCache.get(paperId);
  if (!p) {
    p = api.getData.text(paperId);
    textCache.set(paperId, p);
    p.catch(() => textCache.delete(paperId));
  }
  const pages = await p.catch(() => [] as string[]);
  const q = norm(src.q);
  const words = new Set(q.split(" ").filter((w) => w.length > 2));
  const tryPage = (pi: number) => {
    const list = sentencesOf(pages[pi] ?? "");
    let best = -1;
    let score = 0;
    list.forEach((s, i) => {
      const ns = norm(s);
      const sc = ns.includes(q) || q.includes(ns) ? 1000 + ns.length : [...words].filter((w) => ns.includes(w)).length / Math.max(1, words.size);
      if (sc > score) {
        score = sc;
        best = i;
      }
    });
    return { list, best, score };
  };
  // The model's page number can be off by one; check neighbours if the quote isn't there.
  let page = src.p;
  let hit = tryPage(page - 1);
  if (hit.score < 0.6) {
    for (const alt of [page - 1, page + 1]) {
      const h = tryPage(alt - 1);
      if (h.score > hit.score) {
        hit = h;
        page = alt;
      }
    }
  }
  if (hit.best < 0 || hit.score < 0.3) return { page: src.p, sentence: src.q, index: null };
  let before = 0;
  for (let i = 0; i < page - 1; i++) before += sentencesOf(pages[i] ?? "").length;
  return { page, sentence: hit.list[hit.best], index: before + hit.best + 1 };
}
