"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { ArrowRight, Loader2, X } from "lucide-react";
import type { LinkTarget } from "./internalLinks";

const WIDTH = 460;

/** Hover/click preview of where an internal link points (a figure, table, section or equation). */
export function LinkPreview({
  pdf,
  target,
  top,
  left,
  pinned,
  onJump,
  onClose,
  onHover,
}: {
  pdf: PDFDocumentProxy;
  target: LinkTarget;
  top: number;
  left: number;
  pinned: boolean;
  onJump: (t: LinkTarget) => void;
  onClose: () => void;
  onHover: (inside: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [box, setBox] = useState<{ h: number; offset: number } | null>(null);

  useEffect(() => {
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      const page = await pdf.getPage(target.page);
      if (cancelled || !canvasRef.current) return;
      const base = page.getViewport({ scale: 1 });
      const scale = WIDTH / base.width;
      const vp = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = canvasRef.current;
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      task = page.render({ canvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (cancelled) return;
      const [a, b] = target.crop;
      setBox({ h: Math.min(320, (b - a) * vp.height), offset: a * vp.height });
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, target]);

  return (
    <div
      data-popover
      data-link-preview
      className="absolute z-40 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[0_16px_48px_-12px_rgba(0,0,0,0.35)]"
      style={{ top, left, width: WIDTH + 2 }}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5 text-xs text-gray-600">
        <span className="font-medium text-gray-800">{target.label}</span>
        <span className="text-gray-400">p.{target.page}</span>
        <button
          type="button"
          onClick={() => onJump(target)}
          className="ml-auto flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-violet-700 hover:bg-violet-50"
        >
          이동 <ArrowRight className="size-3.5" />
        </button>
        {pinned && (
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded p-1 hover:bg-gray-100">
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onJump(target)}
        className="relative block w-full cursor-pointer overflow-hidden bg-white"
        style={{ height: box?.h ?? 180 }}
        title="클릭하면 이 위치로 이동"
      >
        <canvas ref={canvasRef} className="absolute left-0" style={{ top: -(box?.offset ?? 0), visibility: box ? "visible" : "hidden" }} />
        {!box && (
          <span className="absolute inset-0 flex items-center justify-center text-gray-400">
            <Loader2 className="size-4 animate-spin" />
          </span>
        )}
      </button>
    </div>
  );
}
