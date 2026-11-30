"use client";

import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";

export function SearchBar({
  query,
  onQuery,
  total,
  current,
  onPrev,
  onNext,
  onClose,
}: {
  query: string;
  onQuery: (q: string) => void;
  total: number;
  current: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div
      data-popup
      className="fixed top-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-gray-200 bg-white px-2 py-1.5 shadow-lg"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Search className="size-4 text-gray-400" />
      <input
        ref={ref}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) onPrev();
            else onNext();
          }
          if (e.key === "Escape") onClose();
        }}
        placeholder="본문에서 찾기"
        className="w-48 bg-transparent px-1 text-sm outline-none"
        aria-label="본문 검색"
      />
      <span className="min-w-12 text-right text-xs text-gray-500 tabular-nums">{query ? (total ? `${current + 1}/${total}` : "0/0") : ""}</span>
      <button type="button" aria-label="이전 결과" onClick={onPrev} disabled={!total} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
        <ChevronUp className="size-4" />
      </button>
      <button type="button" aria-label="다음 결과" onClick={onNext} disabled={!total} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
        <ChevronDown className="size-4" />
      </button>
      <button type="button" aria-label="검색 닫기" onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100">
        <X className="size-4" />
      </button>
    </div>
  );
}

const norm = (s: string) =>
  s
    .replace(/([a-z])-\n([a-z])/g, "$1$2")
    .replace(/\s+/g, " ")
    .toLowerCase();

/** Number of matches of `query` on each page of the extracted text. */
export function countMatches(pages: string[], query: string): number[] {
  const q = norm(query).trim();
  if (q.length < 2) return pages.map(() => 0);
  return pages.map((t) => {
    const s = norm(t);
    let n = 0;
    for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) n++;
    return n;
  });
}
