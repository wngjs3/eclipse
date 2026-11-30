"use client";

import { Eraser, Highlighter, PenLine, Redo2, Trash2, Undo2, X } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** One freehand stroke. Points are page fractions; width is in PDF points (scale-independent). */
export interface Stroke {
  id: string;
  page: number;
  tool: "pen" | "marker";
  color: string;
  width: number;
  points: [number, number][];
}

export interface DrawTool {
  tool: "pen" | "marker" | "eraser";
  color: string;
  width: number;
}

export const PEN_COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a", "#9333ea", "#f59e0b"];
export const MARKER_COLORS = ["#fde047", "#86efac", "#93c5fd", "#f9a8d4"];
const PEN_WIDTHS = [1.2, 2.4, 4];
const MARKER_WIDTHS = [8, 12, 18];

/** Smooth SVG path through the points (quadratic curves through the midpoints). */
function pathOf(points: [number, number][], w: number, h: number): string {
  if (points.length === 0) return "";
  const p = points.map(([x, y]) => [x * w, y * h] as const);
  if (p.length === 1) return `M${p[0][0]} ${p[0][1]} l0.01 0`;
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2;
    const my = (p[i][1] + p[i + 1][1]) / 2;
    d += ` Q${p[i][0]} ${p[i][1]} ${mx} ${my}`;
  }
  const last = p[p.length - 1];
  return `${d} L${last[0]} ${last[1]}`;
}

/** Strokes on one page; captures pointer input while a drawing tool is active. */
export function DrawingLayer({
  page,
  width,
  height,
  strokes,
  tool,
  onAdd,
  onErase,
}: {
  page: number;
  width: number; // page size in PDF points
  height: number;
  strokes: Stroke[];
  tool: DrawTool | null;
  onAdd: (s: Stroke) => void;
  onErase: (ids: string[]) => void;
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const liveRef = useRef<Stroke | null>(null);
  const pointerRef = useRef<number | null>(null);

  if (strokes.length === 0 && !tool) return null;

  const frac = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  const eraseAt = ([x, y]: [number, number]) => {
    const radius = 10 / width; // ~10pt
    const hit = strokes
      .filter((s) =>
        s.points.some(([px, py]) => Math.hypot((px - x) * width, (py - y) * height) < radius * width + s.width / 2),
      )
      .map((s) => s.id);
    if (hit.length) onErase(hit);
  };

  return (
    <svg
      ref={ref}
      data-drawing={page}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("absolute inset-0 size-full", tool ? "z-[15] touch-none" : "pointer-events-none z-[1]")}
      style={{ cursor: tool ? (tool.tool === "eraser" ? "cell" : "crosshair") : undefined }}
      onPointerDown={(e) => {
        if (!tool || (e.pointerType === "mouse" && e.button !== 0)) return;
        // While a pen is on screen, ignore the palm (touch) so it doesn't draw.
        if (e.pointerType === "touch" && pointerRef.current !== null) return;
        e.preventDefault();
        e.stopPropagation();
        (e.target as Element).setPointerCapture(e.pointerId);
        pointerRef.current = e.pointerId;
        const p = frac(e);
        if (tool.tool === "eraser") return eraseAt(p);
        const s: Stroke = { id: crypto.randomUUID(), page, tool: tool.tool, color: tool.color, width: tool.width, points: [p] };
        liveRef.current = s;
        setLive(s);
      }}
      onPointerMove={(e) => {
        if (!tool || pointerRef.current !== e.pointerId) return;
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
        if (tool.tool === "eraser") return eraseAt(frac(e));
        const cur = liveRef.current;
        if (!cur) return;
        const r = ref.current!.getBoundingClientRect();
        const pts = events.map((ev) => [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height] as [number, number]);
        const next = { ...cur, points: [...cur.points, ...pts] };
        liveRef.current = next;
        setLive(next);
      }}
      onPointerUp={(e) => {
        if (pointerRef.current !== e.pointerId) return;
        pointerRef.current = null;
        const s = liveRef.current;
        liveRef.current = null;
        setLive(null);
        if (s) onAdd({ ...s, points: simplify(s.points, 0.0008) });
      }}
      onPointerCancel={() => {
        pointerRef.current = null;
        liveRef.current = null;
        setLive(null);
      }}
      onMouseUp={(e) => tool && e.stopPropagation()}
    >
      {[...strokes, ...(live ? [live] : [])].map((s) => (
        <path
          key={s.id}
          d={pathOf(s.points, width, height)}
          fill="none"
          stroke={s.color}
          strokeWidth={s.width}
          strokeLinecap={s.tool === "marker" ? "butt" : "round"}
          strokeLinejoin="round"
          opacity={s.tool === "marker" ? 0.45 : 1}
          style={s.tool === "marker" ? { mixBlendMode: "multiply" } : undefined}
        />
      ))}
    </svg>
  );
}

/** Drops points closer than `eps` to the previous kept point (keeps files small). */
function simplify(points: [number, number][], eps: number): [number, number][] {
  if (points.length < 3) return points;
  const out: [number, number][] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = out[out.length - 1];
    if (Math.hypot(points[i][0] - x, points[i][1] - y) > eps) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Floating palette shown while drawing. */
export function DrawPalette({
  tool,
  onTool,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClearPage,
  onClose,
}: {
  tool: DrawTool;
  onTool: (t: DrawTool) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearPage: () => void;
  onClose: () => void;
}) {
  const colors = tool.tool === "marker" ? MARKER_COLORS : PEN_COLORS;
  const widths = tool.tool === "marker" ? MARKER_WIDTHS : PEN_WIDTHS;
  const btn = (active: boolean) =>
    cn("flex size-8 items-center justify-center rounded-lg", active ? "bg-violet-100 text-violet-700" : "text-gray-600 hover:bg-gray-100");
  return (
    <div
      data-draw-palette
      className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-gray-200 bg-white px-2 py-1.5 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.35)]"
    >
      <button type="button" title="펜" aria-label="펜" className={btn(tool.tool === "pen")} onClick={() => onTool({ tool: "pen", color: PEN_COLORS[1], width: PEN_WIDTHS[1] })}>
        <PenLine className="size-4" />
      </button>
      <button type="button" title="형광펜" aria-label="형광펜" className={btn(tool.tool === "marker")} onClick={() => onTool({ tool: "marker", color: MARKER_COLORS[0], width: MARKER_WIDTHS[1] })}>
        <Highlighter className="size-4" />
      </button>
      <button type="button" title="지우개" aria-label="지우개" className={btn(tool.tool === "eraser")} onClick={() => onTool({ ...tool, tool: "eraser" })}>
        <Eraser className="size-4" />
      </button>
      {tool.tool !== "eraser" && (
        <>
          <div className="mx-1 h-5 w-px bg-gray-200" />
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`색 ${c}`}
              onClick={() => onTool({ ...tool, color: c })}
              className={cn("size-6 rounded-full ring-offset-2", tool.color === c && "ring-2 ring-violet-500")}
              style={{ background: c }}
            />
          ))}
          <div className="mx-1 h-5 w-px bg-gray-200" />
          {widths.map((w) => (
            <button key={w} type="button" aria-label={`굵기 ${w}`} onClick={() => onTool({ ...tool, width: w })} className={btn(tool.width === w)}>
              <span className="rounded-full bg-current" style={{ width: Math.min(18, w * 2 + 2), height: Math.min(14, w + 1) }} />
            </button>
          ))}
        </>
      )}
      <div className="mx-1 h-5 w-px bg-gray-200" />
      <button type="button" title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!canUndo} className={cn(btn(false), "disabled:opacity-30")} onClick={onUndo}>
        <Undo2 className="size-4" />
      </button>
      <button type="button" title="다시 실행" aria-label="다시 실행" disabled={!canRedo} className={cn(btn(false), "disabled:opacity-30")} onClick={onRedo}>
        <Redo2 className="size-4" />
      </button>
      <button type="button" title="이 페이지 필기 모두 지우기" aria-label="이 페이지 필기 지우기" className={btn(false)} onClick={onClearPage}>
        <Trash2 className="size-4" />
      </button>
      <button type="button" onClick={onClose} className="ml-1 flex items-center gap-1 rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs font-semibold text-white">
        <X className="size-3.5" /> 완료
      </button>
    </div>
  );
}
