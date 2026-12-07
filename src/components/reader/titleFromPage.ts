"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

/**
 * Best guess at the title from page 1: the largest upright text in the top half of the page,
 * joined across consecutive lines of the same size. Skips the rotated arXiv stamp in the margin.
 */
export async function titleFromFirstPage(pdf: PDFDocumentProxy): Promise<string | null> {
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  type Line = { y: number; h: number; x: number; s: string };
  const items: Line[] = [];
  for (const it of tc.items) {
    if (!("str" in it) || !it.str.trim()) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01) continue; // rotated (e.g. arXiv side stamp)
    const h = Math.abs(d) || Math.abs(a);
    const [x, y] = vp.convertToViewportPoint(e, f) as number[];
    if (y > vp.height * 0.6) continue; // titles sit in the upper part
    items.push({ y, h, x, s: it.str });
  }
  const meaningful = items.filter((i) => /[A-Za-zㄱ-힝]{2}/.test(i.s));
  if (!meaningful.length) return null;
  const max = Math.max(...meaningful.map((i) => i.h));
  const big = meaningful.filter((i) => i.h >= max * 0.9).sort((p, q) => p.y - q.y || p.x - q.x);
  // Group into lines, then keep the first run of lines that follow each other closely.
  const lines: Line[][] = [];
  for (const it of big) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - it.y) < it.h * 0.5) last.push(it);
    else lines.push([it]);
  }
  const run: Line[][] = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i][0].y - run[run.length - 1][0].y > max * 2.2) break;
    run.push(lines[i]);
  }
  const title = run
    .map((l) => l.sort((p, q) => p.x - q.x).map((i) => i.s).join(" "))
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/(\w)- (\w)/g, "$1$2")
    .trim();
  return title.length >= 8 && title.length <= 300 ? title : null;
}
