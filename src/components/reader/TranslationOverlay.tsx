"use client";

import { useLayoutEffect, useRef } from "react";
import { InlineMarkdown } from "./Markdown";
import { locateSegments, pageIndex, rectsFor, type AlignedSeg } from "./alignment";

/** A translated block placed over the source text it replaces (page fractions). */
export interface OverlayBox {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  heading: boolean;
  lineH: number; // source line height (fraction of page height) — the starting font size
}

type R = { x: number; y: number; w: number; h: number };

/** Column of a line box: left / right half, or full width. Keeps a paragraph that wraps into the next column apart. */
const columnOf = (r: R) => (r.x + r.w < 0.56 ? "L" : r.x > 0.44 ? "R" : "F");

/**
 * Groups aligned sentences into paragraph blocks and measures where their source text sits,
 * so each block's translation can be laid over the original.
 */
export function layoutOverlay(pageEl: HTMLElement, segs: AlignedSeg[]): OverlayBox[] | null {
  const index = pageIndex(pageEl);
  if (!index) return null;
  const ranges = locateSegments(index, segs);
  const located = segs.map((seg, i) => {
    const range = ranges[i];
    return range ? rectsFor(pageEl, index, range).filter((r) => r.h < 0.05) : [];
  });
  // Two-column page if most text lines are narrower than half the page.
  const all = located.flat();
  const twoCol = all.length > 0 && all.filter((r) => r.w < 0.47).length / all.length > 0.7;
  const blocks = new Map<string, { rects: R[]; texts: string[]; heading: boolean; order: number }>();
  segs.forEach((seg, i) => {
    const rects = located[i];
    if (rects.length === 0) return;
    // A sentence belongs to the column holding most of its text, so one starting mid-line stays in its paragraph.
    const col = twoCol ? (rects.filter((r) => columnOf(r) === "R").length > rects.length / 2 ? "R" : "L") : "F";
    const key = `${seg.p}-${seg.h ? "h" : "b"}-${col}`;
    const b = blocks.get(key) ?? { rects: [], texts: [], heading: !!seg.h, order: i };
    b.rects.push(...rects.filter((r) => col === "F" || columnOf(r) === col));
    b.texts.push(seg.t);
    blocks.set(key, b);
  });
  const out: OverlayBox[] = [];
  for (const b of [...blocks.values()].sort((a, c) => a.order - c.order)) {
    if (b.rects.length === 0) continue;
    const x0 = Math.min(...b.rects.map((r) => r.x));
    const y0 = Math.min(...b.rects.map((r) => r.y));
    const x1 = Math.max(...b.rects.map((r) => r.x + r.w));
    const y1 = Math.max(...b.rects.map((r) => r.y + r.h));
    const heights = b.rects.map((r) => r.h).sort((a, c) => a - c);
    out.push({
      x: x0 - 0.002,
      y: y0 - 0.002,
      w: x1 - x0 + 0.004,
      h: y1 - y0 + 0.004,
      text: b.texts.join(" "),
      heading: b.heading,
      lineH: heights[Math.floor(heights.length / 2)],
    });
  }
  return out;
}

/** Translated block that shrinks its font until it fits the source block. Hover to peek at the original. */
export function OverlayBlock({ box, pageHeightPx }: { box: OverlayBox; pageHeightPx: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let size = Math.max(7, Math.min(28, box.lineH * pageHeightPx * 0.78));
    el.style.fontSize = `${size}px`;
    for (let i = 0; i < 40 && el.scrollHeight > el.clientHeight + 1 && size > 6; i++) {
      size *= 0.94;
      el.style.fontSize = `${size}px`;
    }
  }, [box, pageHeightPx]);
  return (
    <div
      ref={ref}
      data-overlay-block
      title="마우스를 올리면 원문이 보여요"
      className={
        "absolute overflow-hidden rounded-[2px] bg-white text-gray-900 shadow-[0_0_0_1px_rgba(139,92,246,0.15)] transition-opacity duration-150 select-text hover:opacity-0 " +
        (box.heading ? "font-semibold" : "")
      }
      style={{
        left: `${box.x * 100}%`,
        top: `${box.y * 100}%`,
        width: `${box.w * 100}%`,
        height: `${box.h * 100}%`,
        lineHeight: 1.32,
        fontFamily: "var(--answer-font, inherit)",
        wordBreak: "keep-all",
        overflowWrap: "anywhere",
      }}
    >
      <InlineMarkdown>{box.text}</InlineMarkdown>
    </div>
  );
}
