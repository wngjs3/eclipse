"use client";

import type { Highlight, HighlightColor } from "@/lib/reader/types";

export const HIGHLIGHT_COLORS: Record<HighlightColor, { label: string; fill: string; dot: string }> = {
  yellow: { label: "노랑", fill: "rgb(253 224 71 / 0.45)", dot: "#facc15" },
  green: { label: "초록", fill: "rgb(134 239 172 / 0.45)", dot: "#4ade80" },
  blue: { label: "파랑", fill: "rgb(147 197 253 / 0.45)", dot: "#60a5fa" },
  pink: { label: "분홍", fill: "rgb(249 168 212 / 0.45)", dot: "#f472b6" },
  purple: { label: "보라", fill: "rgb(196 181 253 / 0.5)", dot: "#a78bfa" },
};

export type PageRects = { page: number; text: string; rects: Highlight["rects"] };

/** Converts a DOM selection into per-page boxes stored as page-relative fractions. */
export function rectsFromRange(range: Range, pageEls: Map<number, HTMLDivElement>): PageRects[] {
  const byPage = new Map<number, Highlight["rects"]>();
  for (const r of Array.from(range.getClientRects())) {
    if (r.width < 1 || r.height < 1) continue;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    for (const [page, el] of pageEls) {
      const b = el.getBoundingClientRect();
      if (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom) continue;
      const list = byPage.get(page) ?? [];
      list.push({ x: (r.left - b.left) / b.width, y: (r.top - b.top) / b.height, w: r.width / b.width, h: r.height / b.height });
      byPage.set(page, list);
      break;
    }
  }
  const text = range.toString().replace(/\s+/g, " ").trim();
  return [...byPage.entries()].map(([page, rects]) => ({ page, text, rects: mergeLines(rects) }));
}

/** Joins boxes on the same line that touch, so a highlight is one bar per line. */
function mergeLines(rects: Highlight["rects"]): Highlight["rects"] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Highlight["rects"] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last.y + last.h / 2 - (r.y + r.h / 2)) < Math.max(last.h, r.h) * 0.5;
    if (last && sameLine && r.x <= last.x + last.w + 0.01) {
      const x = Math.min(last.x, r.x);
      const right = Math.max(last.x + last.w, r.x + r.w);
      const y = Math.min(last.y, r.y);
      const bottom = Math.max(last.y + last.h, r.y + r.h);
      Object.assign(last, { x, y, w: right - x, h: bottom - y });
    } else out.push({ ...r });
  }
  return out;
}

export function highlightAt(list: Highlight[], page: number, fx: number, fy: number): Highlight | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const h = list[i];
    if (h.page !== page) continue;
    if (h.rects.some((r) => fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h)) return h;
  }
  return null;
}
