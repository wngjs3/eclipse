"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

/** A link annotation on a page, in page fractions. */
export interface LinkArea {
  x: number;
  y: number;
  w: number;
  h: number;
  dest?: unknown; // internal destination (named string or explicit array)
  url?: string; // external link
  cite: boolean; // points into the reference list (handled by the citation card instead)
}

/** Where an internal link or a "Figure 3" mention lands. */
export interface LinkTarget {
  page: number;
  y: number; // fraction of the page height
  label: string;
  /** Part of the page to preview, as [top, bottom] fractions. */
  crop: [number, number];
}

const below = (y: number): [number, number] => [Math.max(0, y - 0.02), Math.min(1, y + 0.3)];
const above = (y: number): [number, number] => [Math.max(0, y - 0.42), Math.min(1, y + 0.08)];

const linkCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<LinkArea[]>>>();

export function loadLinks(pdf: PDFDocumentProxy, pageNumber: number): Promise<LinkArea[]> {
  let byPage = linkCache.get(pdf);
  if (!byPage) linkCache.set(pdf, (byPage = new Map()));
  const hit = byPage.get(pageNumber);
  if (hit) return hit;
  const p = (async () => {
    const page = await pdf.getPage(pageNumber);
    const vp = page.getViewport({ scale: 1 });
    const annots = (await page.getAnnotations({ intent: "display" })) as {
      subtype?: string;
      rect?: number[];
      dest?: unknown;
      url?: string;
      unsafeUrl?: string;
    }[];
    const out: LinkArea[] = [];
    for (const a of annots) {
      if (a.subtype !== "Link" || !a.rect) continue;
      const url = a.url ?? (a.unsafeUrl && /^https?:\/\//i.test(a.unsafeUrl) ? a.unsafeUrl : undefined);
      if (!a.dest && !url) continue;
      const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1]) as number[];
      const [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3]) as number[];
      const name = typeof a.dest === "string" ? a.dest : "";
      out.push({
        x: Math.min(x1, x2) / vp.width,
        y: Math.min(y1, y2) / vp.height,
        w: Math.abs(x2 - x1) / vp.width,
        h: Math.abs(y2 - y1) / vp.height,
        dest: a.dest ?? undefined,
        url,
        // LaTeX cite.*, Elsevier bib*, Springer CR12, T&F CIT0012, others ref-*/R12
        cite: /^cite|^bib|^b\d|^CR\d|^ref[-_]?\d*|^R\d+$/i.test(name),
      });
    }
    return out;
  })().catch(() => []);
  byPage.set(pageNumber, p);
  return p;
}

export function linkAt(links: LinkArea[], fx: number, fy: number, pad = 0.002): LinkArea | null {
  return links.find((l) => fx >= l.x - pad && fx <= l.x + l.w + pad && fy >= l.y - pad && fy <= l.y + l.h + pad) ?? null;
}

/** Resolves a pdf.js destination to a page and a vertical position. */
export async function resolveDest(pdf: PDFDocumentProxy, dest: unknown, label: string): Promise<LinkTarget | null> {
  try {
    const explicit = (typeof dest === "string" ? await pdf.getDestination(dest) : dest) as unknown[] | null;
    if (!Array.isArray(explicit) || explicit.length === 0) return null;
    const ref = explicit[0];
    const index =
      typeof ref === "number" ? ref : await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
    const page = await pdf.getPage(index + 1);
    const vp = page.getViewport({ scale: 1 });
    const kind = (explicit[1] as { name?: string } | undefined)?.name;
    // XYZ left top zoom | FitH top | FitBH top
    const top = kind === "XYZ" ? explicit[3] : kind === "FitH" || kind === "FitBH" ? explicit[2] : null;
    let y = 0;
    if (typeof top === "number") y = Math.max(0, Math.min(1, vp.convertToViewportPoint(0, top)[1] / vp.height));
    return { page: index + 1, y, label, crop: below(y) };
  } catch {
    return null;
  }
}

// ---------- "Figure 3", "Table 2", "Section 4.1", "Eq. (5)" mentions without hyperlinks ----------

export type MentionKind = "figure" | "table" | "section" | "equation" | "algorithm" | "appendix";

const MENTION_RE =
  /\b(Figures?|Figs?\.|Tables?|Tab\.|Sections?|Secs?\.|§|Equations?|Eqs?\.|Algorithms?|Alg\.|Appendix|App\.)\s*~?\(?([A-Z]?\d+(?:\.\d+)*|[A-Z](?=\b))\)?/g;

function kindOf(word: string): MentionKind {
  const w = word.toLowerCase();
  if (w.startsWith("fig")) return "figure";
  if (w.startsWith("tab")) return "table";
  if (w.startsWith("sec") || w === "§") return "section";
  if (w.startsWith("eq")) return "equation";
  if (w.startsWith("alg")) return "algorithm";
  return "appendix";
}

/** The mention covering character `at` of `text`, if any. */
export function mentionIn(text: string, at: number): { kind: MentionKind; num: string; label: string } | null {
  for (const m of text.matchAll(MENTION_RE)) {
    if (m.index! <= at && at <= m.index! + m[0].length) return { kind: kindOf(m[1]), num: m[2], label: m[0].replace(/\s+/g, " ") };
  }
  return null;
}

interface TextLine {
  str: string;
  y: number; // fraction of page height (top of the line)
}

const textCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<TextLine[]>>>();

function pageLines(pdf: PDFDocumentProxy, pageNumber: number): Promise<TextLine[]> {
  let byPage = textCache.get(pdf);
  if (!byPage) textCache.set(pdf, (byPage = new Map()));
  const hit = byPage.get(pageNumber);
  if (hit) return hit;
  const p = (async () => {
    const page = await pdf.getPage(pageNumber);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    // Group items into lines by baseline so "Figure" + "3:" in separate items still match.
    const lines: { y: number; h: number; parts: { x: number; s: string }[] }[] = [];
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const [x, base] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      const h = Math.abs(it.transform[3]) || 10;
      const line = lines.find((l) => Math.abs(l.y - base) < h * 0.4);
      if (line) line.parts.push({ x, s: it.str });
      else lines.push({ y: base, h, parts: [{ x, s: it.str }] });
    }
    return lines.map((l) => ({
      str: l.parts
        .sort((a, b) => a.x - b.x)
        .map((p) => p.s)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
      y: Math.max(0, (l.y - l.h * 1.1) / vp.height),
    }));
  })().catch(() => []);
  byPage.set(pageNumber, p);
  return p;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Finds the caption / heading / equation number a mention refers to. */
export async function locateMention(
  pdf: PDFDocumentProxy,
  mention: { kind: MentionKind; num: string; label: string },
  fromPage: number,
): Promise<LinkTarget | null> {
  const n = esc(mention.num);
  const re: Record<MentionKind, RegExp> = {
    figure: new RegExp(`^(Figure|Fig\\.?)\\s*${n}\\s*[:.|]`, "i"),
    table: new RegExp(`^(Table|Tab\\.?)\\s*${n}\\s*[:.|]`, "i"),
    algorithm: new RegExp(`^(Algorithm|Alg\\.?)\\s*${n}\\b`, "i"),
    section: new RegExp(`^${n}\\.?\\s+[A-Z][^.]{1,80}$`),
    appendix: new RegExp(`^(Appendix\\s+)?${n}\\.?\\s+[A-Z][^.]{1,80}$`),
    equation: new RegExp(`\\(${n}\\)$`),
  };
  const pattern = re[mention.kind];
  // Look from the mentioning page onward first (captions usually follow), then wrap around.
  const order = [...Array(pdf.numPages)].map((_, i) => ((fromPage - 1 + i) % pdf.numPages) + 1);
  for (const p of order) {
    for (const line of await pageLines(pdf, p)) {
      if (pattern.test(line.str))
        return { page: p, y: line.y, label: mention.label, crop: mention.kind === "figure" ? above(line.y) : below(line.y) };
    }
  }
  return null;
}
