"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

/**
 * Best guess at the title from page 1: the largest upright text line in the upper part of the
 * page that is centred or spans much of the width — so a journal name tucked into a corner of the
 * header ("Artificial Intelligence") or the rotated arXiv stamp is skipped — joined with the next
 * lines of the same size.
 */
export async function titleFromFirstPage(pdf: PDFDocumentProxy): Promise<string | null> {
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  type Item = { x0: number; x1: number; y: number; h: number; s: string };
  const items: Item[] = [];
  for (const it of tc.items) {
    if (!("str" in it) || !it.str.trim()) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01) continue; // rotated (e.g. arXiv side stamp)
    const h = Math.abs(d) || Math.abs(a);
    const [x, y] = vp.convertToViewportPoint(e, f) as number[];
    if (y > vp.height * 0.6) continue; // titles sit in the upper part
    items.push({ x0: x / vp.width, x1: (x + it.width) / vp.width, y: y / vp.height, h, s: it.str });
  }
  // Lines: items on the same baseline with about the same font size.
  type Line = { y: number; h: number; x0: number; x1: number; parts: Item[] };
  const lines: Line[] = [];
  for (const it of [...items].sort((p, q) => p.y - q.y || p.x0 - q.x0)) {
    const line = lines.find((l) => Math.abs(l.y - it.y) * vp.height < it.h * 0.5 && Math.abs(l.h - it.h) < it.h * 0.15);
    if (line) {
      line.parts.push(it);
      line.x0 = Math.min(line.x0, it.x0);
      line.x1 = Math.max(line.x1, it.x1);
    } else lines.push({ y: it.y, h: it.h, x0: it.x0, x1: it.x1, parts: [it] });
  }
  const text = (l: Line) =>
    l.parts
      .sort((p, q) => p.x0 - q.x0)
      .map((p) => p.s)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  const titleLike = (l: Line) => {
    const centre = (l.x0 + l.x1) / 2;
    return /[A-Za-zㄱ-힝]{2}/.test(text(l)) && (Math.abs(centre - 0.5) <= 0.12 || l.x1 - l.x0 >= 0.35);
  };
  const candidates = lines.filter(titleLike);
  if (!candidates.length) return null;
  const top = Math.max(...candidates.map((l) => l.h));
  const run: Line[] = [];
  for (const l of candidates.filter((c) => c.h >= top * 0.92).sort((p, q) => p.y - q.y)) {
    if (run.length && (l.y - run[run.length - 1].y) * vp.height > top * 2.2) break;
    run.push(l);
  }
  const title = run
    .map(text)
    .join(" ")
    .replace(/(\w)- (\w)/g, "$1$2")
    .trim();
  return title.length >= 8 && title.length <= 300 ? title : null;
}
