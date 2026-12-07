"use client";

import type { Highlight } from "@/lib/reader/types";
import type { AlignedSeg } from "./alignment";
import { HIGHLIGHT_COLORS } from "./highlights";
import type { AutoHighlightSet } from "./settings";
import { autoTextStyle, type AutoPick } from "./useAutoHighlights";

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/** Does highlighted text cover (most of) this source sentence, or sit inside it? */
function covers(text: string, sentence: string): boolean {
  const a = words(text);
  const b = words(sentence);
  if (a.size === 0 || b.size === 0) return false;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both >= Math.min(3, a.size) && both / Math.min(a.size, b.size) >= 0.7;
}

/**
 * Style for each translated sentence whose source sentence the reader highlighted (their colour)
 * or the AI picked (the colour set), so highlights show on the Korean side too.
 */
export function segMarks(
  segs: AlignedSeg[] | null,
  highlights: Highlight[],
  picks: AutoPick[] | undefined,
  set: AutoHighlightSet,
  showAuto: boolean,
): Record<number, React.CSSProperties> {
  const out: Record<number, React.CSSProperties> = {};
  if (!segs?.length) return out;
  segs.forEach((seg, i) => {
    const pick = showAuto ? picks?.find((p) => covers(p.s, seg.s)) : undefined;
    if (pick) out[i] = autoTextStyle(pick.k, set);
    const h = highlights.find((x) => covers(x.text, seg.s));
    if (h) out[i] = { ...out[i], backgroundColor: HIGHLIGHT_COLORS[h.color].fill };
  });
  return out;
}
