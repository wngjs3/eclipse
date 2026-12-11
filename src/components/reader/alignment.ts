"use client";

import type { Highlight } from "@/lib/reader/types";

/** One translated sentence, aligned to its source sentence on the page. */
export interface AlignedSeg {
  p: number; // paragraph number
  h?: boolean; // heading
  s: string; // source sentence (as on the page)
  t: string; // translation
}

/** Aligned translations are JSON lines; older translations are plain Markdown. */
export function parseAligned(text: string | undefined): AlignedSeg[] | null {
  if (!text) return null;
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("{")) return null;
  const out: AlignedSeg[] = [];
  for (const line of trimmed.split("\n")) {
    const l = line.trim();
    if (!l.startsWith("{")) continue;
    try {
      const o = JSON.parse(l) as Partial<AlignedSeg>;
      if (typeof o.s === "string" && typeof o.t === "string") out.push({ p: Number(o.p) || 0, h: !!o.h, s: o.s, t: o.t });
    } catch {
      /* partial line while streaming */
    }
  }
  return out;
}

// ---------- locating source sentences in the pdf.js text layer ----------

interface PageIndex {
  norm: string; // normalized page text
  map: { node: Text; offset: number }[]; // norm index → text position
}

const indexCache = new WeakMap<HTMLElement, { first: Element; count: number; index: PageIndex }>();

const normChar = (c: string) => (/\s/.test(c) ? " " : c.toLowerCase());

/** Builds a normalized string of the page's text layer with a map back to text nodes. */
export function pageIndex(pageEl: HTMLElement): PageIndex | null {
  const spans = Array.from(pageEl.querySelectorAll<HTMLElement>(".textLayer > span"));
  if (spans.length === 0) return null;
  const hit = indexCache.get(pageEl);
  // The text layer is rebuilt on zoom, so the cache is valid only for the same span elements.
  if (hit && hit.count === spans.length && hit.first === spans[0]) return hit.index;
  let norm = "";
  const map: PageIndex["map"] = [];
  const push = (c: string, node: Text, offset: number) => {
    const n = normChar(c);
    if (n === " " && (norm.length === 0 || norm.endsWith(" "))) return;
    norm += n;
    map.push({ node, offset });
  };
  for (let i = 0; i < spans.length; i++) {
    const node = spans[i].firstChild;
    if (!(node instanceof Text)) continue;
    const t = node.data;
    const next = spans[i + 1]?.textContent ?? "";
    // "trans-" + "lation" across a line break → "translation"
    const dehyphen = /[a-z]-$/.test(t) && /^[a-z]/.test(next);
    for (let k = 0; k < t.length - (dehyphen ? 1 : 0); k++) push(t[k], node, k);
    if (!dehyphen && !norm.endsWith(" ")) push(" ", node, t.length);
  }
  const index = { norm, map };
  indexCache.set(pageEl, { first: spans[0], count: spans.length, index });
  return index;
}

const normalize = (s: string) =>
  s
    .replace(/([a-z])-\s+([a-z])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Character range of `sentence` in the page index (exact, else anchored on its start and end). */
export function findSentence(index: PageIndex, sentence: string, from = 0): [number, number] | null {
  return findInNorm(index.norm, sentence, from);
}

// The page text without spaces and hyphens, with each character's index in the full string: pdf.js
// splits items mid-word (superscripts "Wu∗1,2", font changes) and hyphenation is undone differently,
// so spacing and hyphens differ from the extracted text.
const compactCache = new Map<string, { c: string; at: number[] }>();
function compactOf(norm: string) {
  let hit = compactCache.get(norm);
  if (hit) return hit;
  let c = "";
  const at: number[] = [];
  for (let i = 0; i < norm.length; i++) {
    if (norm[i] === " " || norm[i] === "-") continue;
    c += norm[i];
    at.push(i);
  }
  hit = { c, at };
  if (compactCache.size > 60) compactCache.clear();
  compactCache.set(norm, hit);
  return hit;
}

/** Same search on any normalized page string (e.g. one built from pdf.js text content). */
export function findInNorm(norm: string, sentence: string, from = 0): [number, number] | null {
  const s = normalize(sentence);
  if (s.length < 2) return null;
  let at = norm.indexOf(s, from);
  if (at < 0) at = norm.indexOf(s);
  if (at >= 0) return [at, at + s.length];
  // Ignore spacing; then, as PDF text often differs slightly (ligatures, math), anchor on the start and end.
  const { c, at: pos } = compactOf(norm);
  const sc = s.replace(/[ -]/g, "");
  if (sc.length < 2) return null;
  let lo = 0;
  let hi = pos.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pos[mid] < from) lo = mid + 1;
    else hi = mid;
  }
  const find = (needle: string, start: number) => {
    const k = c.indexOf(needle, start);
    return k >= 0 ? k : c.indexOf(needle);
  };
  const range = (a: number, b: number): [number, number] => [pos[a], pos[Math.min(pos.length - 1, b - 1)] + 1];
  const k = find(sc, lo);
  if (k >= 0) return range(k, k + sc.length);
  const head = sc.slice(0, Math.min(24, sc.length));
  const tail = sc.slice(-Math.min(16, sc.length));
  const a = find(head, lo);
  if (a < 0) return null;
  const b = c.indexOf(tail, a);
  if (b < 0 || b - a > sc.length * 1.6 + 30) return range(a, Math.min(c.length, a + sc.length));
  return range(a, b + tail.length);
}

/** Page-relative boxes (fractions) for a normalized character range. */
export function rectsFor(pageEl: HTMLElement, index: PageIndex, [a, b]: [number, number]): Highlight["rects"] {
  const start = index.map[a];
  const end = index.map[Math.max(a, b - 1)];
  if (!start || !end) return [];
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, Math.min(end.node.data.length, end.offset + 1));
  const pb = pageEl.getBoundingClientRect();
  return Array.from(range.getClientRects())
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .map((r) => ({ x: (r.left - pb.left) / pb.width, y: (r.top - pb.top) / pb.height, w: r.width / pb.width, h: r.height / pb.height }));
}

/** Normalized index of a text position (from caretPositionFromPoint / a selection). */
export function indexOfPosition(index: PageIndex, node: Node, offset: number): number | null {
  for (let i = 0; i < index.map.length; i++) {
    const m = index.map[i];
    if (m.node === node && m.offset >= offset) return i;
  }
  for (let i = index.map.length - 1; i >= 0; i--) if (index.map[i].node === node) return i;
  return null;
}

/** For each segment, its range on the page (null if not found), searching in reading order. */
export function locateSegments(index: PageIndex, segs: AlignedSeg[]): ([number, number] | null)[] {
  let cursor = 0;
  return segs.map((seg) => {
    const r = findSentence(index, seg.s, cursor);
    if (r) cursor = r[0];
    return r;
  });
}
