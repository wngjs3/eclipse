"use client";

import { BookOpenCheck, ExternalLink, GraduationCap, Languages, Loader2, Quote } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { PaperLookup, Reference } from "@/lib/reader/types";
import { api, streamAi } from "./client-api";
import { Markdown } from "./Markdown";
import { engineFor, useSettings } from "./settings";

export const refKey = (r: Reference) => r.arxivId ?? r.doi ?? r.title ?? r.text.slice(0, 80);

// Lookups go out two at a time: a popup with many citations shouldn't trip the services' rate limits.
const lookupCache = new Map<string, Promise<PaperLookup>>();
let active = 0;
const waiting: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}
function lookupRef(r: Reference): Promise<PaperLookup> {
  const key = refKey(r);
  let p = lookupCache.get(key);
  if (!p) {
    p = limited(() => api.lookup({ arxiv: r.arxivId, doi: r.doi, title: r.title ?? r.text.slice(0, 200) }));
    p.catch(() => lookupCache.delete(key));
    lookupCache.set(key, p);
  }
  return p;
}

/** Where to read the paper: a direct link when we know one, else Eclipse's resolver (opens at once, then jumps). */
export function readUrl(r: Reference, info: PaperLookup | null): string {
  if (info?.found && info.url) return info.url;
  if (r.arxivId) return `https://arxiv.org/abs/${r.arxivId}`;
  if (r.doi) return `https://doi.org/${r.doi}`;
  if (r.url && /^https?:\/\//i.test(r.url)) return r.url;
  const sp = new URLSearchParams({ title: (info?.title ?? r.title ?? r.text).slice(0, 300) });
  return `/api/open?${sp}`;
}

interface Props {
  paperId: string;
  reference: Reference;
  context?: string; // sentence in the current paper that cites it
  summary?: string;
  onSummary: (key: string, text: string) => void;
  defaultOpen?: boolean;
  /** Metadata already known (related papers), so no lookup is needed. */
  preset?: PaperLookup;
  /** Replaces the "[12]" label chip. */
  badge?: string;
}

/** A cited paper: metadata from Semantic Scholar / arXiv, a Korean summary on demand, and "open in Eclipse". */
export function CitationCard({ paperId, reference: r, context, summary, onSummary, defaultOpen = true, preset, badge }: Props) {
  const { settings } = useSettings();
  const [open, setOpen] = useState(defaultOpen);
  const [info, setInfo] = useState<PaperLookup | null>(preset ?? null);
  const [error, setError] = useState<string | null>(null);
  const [showAbstract, setShowAbstract] = useState(false);
  const [ko, setKo] = useState(summary ?? "");
  const [koBusy, setKoBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || info) return;
    let alive = true;
    lookupRef(r)
      .then((x) => alive && setInfo(x))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [open, info, r, attempt]);

  const retry = () => {
    lookupCache.delete(refKey(r));
    setError(null);
    setAttempt((n) => n + 1);
  };

  const title = info?.found ? info.title : r.title;
  const scholar = `https://scholar.google.com/scholar?q=${encodeURIComponent(title ?? r.text.slice(0, 200))}`;

  const summarize = async () => {
    setKoBusy(true);
    setKo("");
    const material = [
      `Title: ${title ?? "(unknown)"}`,
      info?.authors.length ? `Authors: ${info.authors.slice(0, 8).join(", ")}` : "",
      info?.year ? `Year: ${info.year}` : "",
      info?.venue ? `Venue: ${info.venue}` : "",
      info?.abstract ? `Abstract: ${info.abstract}` : `Reference entry: ${r.text}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      const full = await streamAi(
        { ...engineFor(settings), task: "ref-summary", paperId, text: material, question: context, lang: settings.lang },
        setKo,
      );
      if (!full.includes("[오류]")) onSummary(refKey(r), full);
    } catch (e) {
      setKo(`[오류] ${(e as Error).message}`);
    } finally {
      setKoBusy(false);
    }
  };

  const read = readUrl(r, info);
  const pdfUrl = info?.pdfUrl ?? (r.arxivId ? `https://arxiv.org/pdf/${r.arxivId}` : null);

  /** Brings the PDF into the library and opens it in Eclipse. */
  const importPaper = async () => {
    if (!pdfUrl) return;
    setOpening(true);
    try {
      const meta = await api.importUrl(pdfUrl);
      if (info?.title && meta.title !== info.title) await api.updatePaper(meta.id, { title: info.title }).catch(() => undefined);
      window.open(`/paper/${meta.id}`, "_blank");
    } catch (e) {
      setError(`가져오지 못했어요: ${(e as Error).message}`);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 px-3 py-2.5 text-left">
        <span className="mt-0.5 shrink-0 rounded bg-violet-50 px-1.5 text-[11px] font-semibold text-violet-700">
          {badge ?? (/^\d+$/.test(r.label) ? `[${r.label}]` : r.label || "ref")}
        </span>
        <span className="min-w-0 flex-1">
          <a
            href={read}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="원문 열기"
            className="block text-[13px] leading-5 font-semibold text-gray-900 hover:text-violet-700 hover:underline"
          >
            {title ?? r.text.slice(0, 140)}
          </a>
          {info?.found ? (
            <span className="mt-0.5 block text-xs text-gray-500">
              {[info.authors.slice(0, 3).join(", ") + (info.authors.length > 3 ? " 외" : ""), info.venue, info.year]
                .filter(Boolean)
                .join(" · ")}
              {info.citationCount != null && <> · 인용 {info.citationCount.toLocaleString()}회</>}
            </span>
          ) : (
            !info && open && !error && <Loader2 className="mt-1 size-3.5 animate-spin text-gray-400" />
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-2.5 border-t border-gray-100 px-3 py-2.5">
          {error && (
            <p className="flex items-center gap-2 text-xs text-gray-500">
              논문 정보 서버가 지금 바빠서 요약 정보를 못 불러왔어요. 원문 보기는 그대로 돼요.
              <button type="button" onClick={retry} className="shrink-0 font-medium text-violet-700 hover:underline">
                다시 시도
              </button>
            </p>
          )}
          {info && !info.found && <p className="text-xs text-gray-500">온라인에서 이 논문 정보를 찾지 못했어요. 참고문헌 원문을 보여드려요.</p>}
          {(!info?.found || !info.abstract) && info && <p className="text-xs leading-5 text-gray-600">{r.text}</p>}

          {info?.tldr && (
            <p className="rounded-lg bg-gray-50 px-2.5 py-2 text-xs leading-5 text-gray-700">
              <span className="font-semibold text-gray-900">TL;DR</span> {info.tldr}
            </p>
          )}

          {ko ? (
            <div className="rounded-lg bg-violet-50/60 px-2.5 py-2">
              <Markdown className={cn("text-[13px]", koBusy && "reader-caret")}>{ko}</Markdown>
            </div>
          ) : null}

          {info?.abstract && (
            <div>
              <p className={cn("text-xs leading-5 text-gray-600", !showAbstract && "line-clamp-4")}>{info.abstract}</p>
              <button type="button" onClick={() => setShowAbstract((v) => !v)} className="mt-0.5 text-xs font-medium text-violet-700">
                {showAbstract ? "초록 접기" : "초록 전체 보기"}
              </button>
            </div>
          )}

          {context && (
            <p className="flex gap-1.5 text-[11px] leading-4 text-gray-400">
              <Quote className="size-3 shrink-0" /> <span className="line-clamp-2">{context}</span>
            </p>
          )}

          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <a
              href={read}
              target="_blank"
              rel="noreferrer"
              data-read-link
              className="flex items-center gap-1 rounded-lg bg-[#1e1b4b] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-black"
            >
              <ExternalLink className="size-3.5" /> 원문 보기
            </a>
            {pdfUrl && (
              <button
                type="button"
                disabled={opening}
                onClick={() => void importPaper()}
                title="PDF를 라이브러리로 가져와 Eclipse에서 열어요"
                className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {opening ? <Loader2 className="size-3.5 animate-spin" /> : <BookOpenCheck className="size-3.5" />} Eclipse에서 열기
              </button>
            )}
            <button
              type="button"
              disabled={koBusy || (!info && !error)}
              onClick={() => void summarize()}
              className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {koBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Languages className="size-3.5" />}
              {ko ? "다시 요약" : "한국어로 요약"}
            </button>
            <a
              href={scholar}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-50 hover:text-gray-800"
            >
              <GraduationCap className="size-3.5" /> Scholar
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
