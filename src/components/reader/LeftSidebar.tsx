"use client";

import { ChevronRight, List, PanelLeftClose, Rows3 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { cn } from "@/lib/utils";

interface OutlineNode {
  title: string;
  page: number | null;
  items: OutlineNode[];
}

type RawOutline = { title: string; dest: string | unknown[] | null; items: RawOutline[] };

async function resolveOutline(pdf: PDFDocumentProxy, items: RawOutline[]): Promise<OutlineNode[]> {
  const out: OutlineNode[] = [];
  for (const it of items) {
    let page: number | null = null;
    try {
      const dest = typeof it.dest === "string" ? await pdf.getDestination(it.dest) : it.dest;
      const ref = Array.isArray(dest) ? dest[0] : null;
      if (ref && typeof ref === "object") page = (await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0])) + 1;
      else if (typeof ref === "number") page = ref + 1;
    } catch {
      /* unresolved destination */
    }
    out.push({ title: it.title, page, items: await resolveOutline(pdf, it.items ?? []) });
  }
  return out;
}

/** Table of contents (PDF outline) and page thumbnails. */
export function LeftSidebar({ pdf, page, onJump, onClose }: { pdf: PDFDocumentProxy; page: number; onJump: (p: number) => void; onClose: () => void }) {
  const [tab, setTab] = useState<"outline" | "thumbs">("outline");
  const [outline, setOutline] = useState<OutlineNode[] | null>(null);

  useEffect(() => {
    let alive = true;
    pdf
      .getOutline()
      .then((o) => resolveOutline(pdf, (o ?? []) as RawOutline[]))
      .then((o) => {
        if (!alive) return;
        setOutline(o);
        if (o.length === 0) setTab("thumbs");
      })
      .catch(() => alive && setOutline([]));
    return () => {
      alive = false;
    };
  }, [pdf]);

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-gray-100 px-2">
        {(
          [
            ["outline", "목차", List],
            ["thumbs", "썸네일", Rows3],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px]",
              tab === id ? "bg-violet-50 font-semibold text-violet-700" : "text-gray-500 hover:bg-gray-100",
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
        <button type="button" aria-label="왼쪽 사이드바 닫기" onClick={onClose} className="ml-auto rounded-lg p-1.5 text-gray-500 hover:bg-gray-100">
          <PanelLeftClose className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "outline" ? (
          outline === null ? null : outline.length === 0 ? (
            <p className="p-4 text-xs leading-5 text-gray-500">이 PDF에는 목차 정보가 없어요. 썸네일로 이동해 보세요.</p>
          ) : (
            <ul className="py-2 text-[13px]">
              {outline.map((n, i) => (
                <OutlineItem key={i} node={n} depth={0} current={page} onJump={onJump} />
              ))}
            </ul>
          )
        ) : (
          <Thumbnails pdf={pdf} page={page} onJump={onJump} />
        )}
      </div>
    </aside>
  );
}

function OutlineItem({ node, depth, current, onJump }: { node: OutlineNode; depth: number; current: number; onJump: (p: number) => void }) {
  const [open, setOpen] = useState(depth < 1);
  return (
    <li>
      <div className="flex items-center" style={{ paddingLeft: 8 + depth * 12 }}>
        {node.items.length > 0 ? (
          <button type="button" aria-label={open ? "접기" : "펼치기"} onClick={() => setOpen((v) => !v)} className="rounded p-0.5 text-gray-400 hover:bg-gray-100">
            <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
          </button>
        ) : (
          <span className="w-[18px]" />
        )}
        <button
          type="button"
          disabled={!node.page}
          onClick={() => node.page && onJump(node.page)}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-gray-100",
            node.page === current && "font-semibold text-violet-700",
          )}
        >
          <span className="min-w-0 flex-1 truncate">{node.title}</span>
          {node.page && <span className="shrink-0 text-[11px] text-gray-400 tabular-nums">{node.page}</span>}
        </button>
      </div>
      {open && node.items.length > 0 && (
        <ul>
          {node.items.map((c, i) => (
            <OutlineItem key={i} node={c} depth={depth + 1} current={current} onJump={onJump} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Thumbnails({ pdf, page, onJump }: { pdf: PDFDocumentProxy; page: number; onJump: (p: number) => void }) {
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    listRef.current?.querySelector(`[data-thumb="${page}"]`)?.scrollIntoView({ block: "nearest" });
  }, [page]);
  return (
    <div ref={listRef} className="grid gap-3 p-3">
      {Array.from({ length: pdf.numPages }, (_, i) => (
        <Thumb key={i} pdf={pdf} n={i + 1} active={page === i + 1} onClick={() => onJump(i + 1)} />
      ))}
    </div>
  );
}

function Thumb({ pdf, n, active, onClick }: { pdf: PDFDocumentProxy; n: number; active: boolean; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || drawn) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting || cancelled) return;
        io.disconnect();
        const p = await pdf.getPage(n);
        const vp = p.getViewport({ scale: 200 / p.getViewport({ scale: 1 }).width });
        el.width = Math.floor(vp.width);
        el.height = Math.floor(vp.height);
        await p.render({ canvas: el, viewport: vp }).promise.catch(() => undefined);
        if (!cancelled) setDrawn(true);
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [pdf, n, drawn]);
  return (
    <button type="button" data-thumb={n} onClick={onClick} className="group flex flex-col items-center gap-1">
      <canvas
        ref={ref}
        className={cn("w-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.08)]", active ? "ring-2 ring-violet-500" : "group-hover:ring-2 group-hover:ring-gray-300")}
        style={{ aspectRatio: "0.77" }}
      />
      <span className={cn("text-[11px] tabular-nums", active ? "font-semibold text-violet-700" : "text-gray-500")}>{n}</span>
    </button>
  );
}
