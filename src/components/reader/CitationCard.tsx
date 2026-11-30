"use client";

import { BookOpenCheck, ExternalLink, GraduationCap, Languages, Loader2, Quote } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { PaperLookup, Reference } from "@/lib/reader/types";
import { api, streamAi } from "./client-api";
import { Markdown } from "./Markdown";
import { engineFor, useSettings } from "./settings";

export const refKey = (r: Reference) => r.arxivId ?? r.doi ?? r.title ?? r.text.slice(0, 80);

const lookupCache = new Map<string, Promise<PaperLookup>>();
function lookupRef(r: Reference): Promise<PaperLookup> {
  const key = refKey(r);
  let p = lookupCache.get(key);
  if (!p) {
    p = api.lookup({ arxiv: r.arxivId, doi: r.doi, title: r.title ?? r.text.slice(0, 200) });
    p.catch(() => lookupCache.delete(key));
    lookupCache.set(key, p);
  }
  return p;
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

  useEffect(() => {
    if (!open || info) return;
    let alive = true;
    lookupRef(r)
      .then((x) => alive && setInfo(x))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [open, info, r]);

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

  const openPaper = async () => {
    if (!info?.pdfUrl) {
      window.open(info?.url ?? scholar, "_blank", "noopener");
      return;
    }
    setOpening(true);
    try {
      const meta = await api.importUrl(info.pdfUrl);
      if (info.title && meta.title !== info.title) await api.updatePaper(meta.id, { title: info.title }).catch(() => undefined);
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
          <span className="block text-[13px] leading-5 font-semibold text-gray-900">{title ?? r.text.slice(0, 140)}</span>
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
          {error && <p className="text-xs text-red-600">{error}</p>}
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
            <button
              type="button"
              disabled={opening || (!info && !error)}
              onClick={() => void openPaper()}
              className="flex items-center gap-1 rounded-lg bg-[#1e1b4b] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {opening ? <Loader2 className="size-3.5 animate-spin" /> : <BookOpenCheck className="size-3.5" />}
              {info?.pdfUrl ? "이 논문 열기" : "원문 보기"}
            </button>
            <button
              type="button"
              disabled={koBusy || (!info && !error)}
              onClick={() => void summarize()}
              className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {koBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Languages className="size-3.5" />}
              {ko ? "다시 요약" : "한국어로 요약"}
            </button>
            {info?.url && (
              <a
                href={info.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-50 hover:text-gray-800"
              >
                <ExternalLink className="size-3.5" /> 원문 페이지
              </a>
            )}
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
