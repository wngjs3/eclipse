"use client";

import { Copy, Languages, Loader2, ScanSearch, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "./Markdown";
import { formatMathForCopy, useSettings } from "./settings";

export interface CardState {
  id: string;
  kind: "explain" | "translate" | "figure";
  page: number;
  quote: string;
  image?: string;
  answer: string;
  loading: boolean;
  error?: string;
  top: number; // px within the scroll content
  left: number;
}

const TITLES = { explain: "설명", translate: "번역", figure: "그림·수식 설명" } as const;
const ICONS = { explain: Sparkles, translate: Languages, figure: ScanSearch } as const;

/** Floating result card next to the selection / captured region. */
export function AnswerCard({ card, onClose, onStop }: { card: CardState; onClose: () => void; onStop: () => void }) {
  const [copied, setCopied] = useState(false);
  const { settings } = useSettings();
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    void ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  const Icon = ICONS[card.kind];
  return (
    <div
      ref={ref}
      className="absolute z-30 w-[380px] max-w-[calc(100vw-32px)] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.25)]"
      style={{ top: card.top, left: card.left }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
        <Icon className="size-4 text-violet-600" />
        <span className="text-[13px] font-semibold">{TITLES[card.kind]}</span>
        <span className="text-xs text-gray-400">p.{card.page}</span>
        <div className="ml-auto flex items-center gap-1">
          {card.loading ? (
            <button type="button" onClick={onStop} className="rounded-md px-2 py-0.5 text-xs text-gray-500 hover:bg-gray-100">
              중지
            </button>
          ) : (
            <button
              type="button"
              aria-label="복사"
              onClick={() => {
                void navigator.clipboard.writeText(formatMathForCopy(card.answer, settings.mathCopy)).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                });
              }}
              className="rounded-md p-1 text-gray-500 hover:bg-gray-100"
            >
              {copied ? <span className="px-1 text-xs">복사됨</span> : <Copy className="size-3.5" />}
            </button>
          )}
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded-md p-1 text-gray-500 hover:bg-gray-100">
            <X className="size-4" />
          </button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-y-auto px-4 py-3">
        {card.quote && (
          <p className="mb-2 line-clamp-3 border-l-2 border-violet-300 pl-2 text-xs leading-5 text-gray-500">{card.quote}</p>
        )}
        {card.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.image} alt="선택한 영역" className="mb-3 max-h-40 rounded border border-gray-100" />
        )}
        {card.error ? (
          <p className="text-sm text-red-600">{card.error}</p>
        ) : card.answer ? (
          <Markdown className={card.loading ? "reader-caret" : undefined}>{card.answer}</Markdown>
        ) : (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="size-4 animate-spin" /> 생각하는 중…
          </p>
        )}
      </div>
    </div>
  );
}
