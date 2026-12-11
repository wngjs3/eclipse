"use client";

import { Check, Copy, Loader2, RefreshCw, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { PaperMeta } from "@/lib/reader/types";
import { api, type BibEntry } from "./client-api";

const KIND: Record<BibEntry["kind"], string> = {
  conference: "학회 논문 (@inproceedings: author, title, booktitle, year)",
  journal: "저널 논문 (@article: author, title, journal, volume, number, pages, year)",
  arxiv: "arXiv 논문 (@article: author, title, journal, year)",
  openreview: "OpenReview 논문 (@article: author, title, journal, year)",
  web: "웹 문서 (@misc, url 포함)",
};

const SOURCE: Record<BibEntry["source"], string> = {
  dblp: "DBLP",
  doi: "DOI 등록 정보(doi.org)",
  arxiv: "arXiv",
  semanticscholar: "Semantic Scholar",
  metadata: "라이브러리의 논문 정보",
};

/** One-line explanation of where an entry came from, for toasts and notes. */
export function bibNote(b: BibEntry): string {
  if (b.edited) return "직접 고친 BibTeX를 복사했어요.";
  const kind = { conference: "학회", journal: "저널", arxiv: "arXiv", openreview: "OpenReview", web: "웹 문서" }[b.kind];
  const warn = b.complete === false ? " 학회·저널 여부를 확인하지 못해 잠시 뒤 다시 확인해요." : "";
  return `${kind} 형식으로 정리한 BibTeX를 복사했어요 (${SOURCE[b.source]} 기준).${warn}`;
}

export const citeKeyOf = (bib: string) => /^@\w+\s*\{\s*([^,\s]+)/.exec(bib.trim())?.[1] ?? null;

/** View, copy and edit a paper's BibTeX entry (house style; the source's original entry for reference). */
export function BibtexDialog({ paper, onClose }: { paper: PaperMeta; onClose: () => void }) {
  const [entry, setEntry] = useState<BibEntry | null>(null);
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"styled" | "original">("styled");
  const [busy, setBusy] = useState<string | null>("불러오는 중…");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const apply = (b: BibEntry) => {
    setEntry(b);
    setText(b.bibtex);
    setBusy(null);
  };

  useEffect(() => {
    void api
      .bibtex(paper.id)
      .then(apply)
      .catch((e: Error) => {
        setError(e.message);
        setBusy(null);
      });
  }, [paper.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = (key: string, value: string) =>
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1200);
    });

  const run = async (label: string, f: () => Promise<BibEntry>) => {
    setBusy(label);
    setError(null);
    try {
      apply(await f());
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const dirty = !!entry && text.trim() !== entry.bibtex.trim();
  const key = citeKeyOf(text);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="BibTeX" data-bibtex-dialog className="flex max-h-[90vh] w-[640px] max-w-full flex-col rounded-2xl bg-white p-5 text-sm text-gray-800 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">BibTeX</h2>
            <p className="mt-0.5 line-clamp-1 text-xs text-gray-500">{paper.title}</p>
          </div>
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded-md p-1 text-gray-400 hover:bg-gray-100">
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-3 flex gap-1 rounded-lg bg-gray-100 p-0.5 text-xs">
          {(["styled", "original"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn("flex-1 rounded-md py-1.5", tab === t ? "bg-white font-medium shadow-sm" : "text-gray-500")}
            >
              {t === "styled" ? (entry?.edited ? "정리된 BibTeX (직접 고침)" : "정리된 BibTeX") : "원본 (출처 그대로)"}
            </button>
          ))}
        </div>

        {busy && !entry ? (
          <div className="flex h-56 items-center justify-center gap-2 text-gray-500">
            <Loader2 className="size-4 animate-spin" /> {busy}
          </div>
        ) : tab === "styled" ? (
          <textarea
            aria-label="BibTeX 편집"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className="mt-3 h-64 w-full resize-y rounded-xl border border-gray-200 bg-gray-50 p-3 font-mono text-xs leading-5 outline-none focus:border-violet-400 focus:bg-white"
          />
        ) : (
          <pre className="mt-3 h-64 overflow-auto rounded-xl border border-gray-200 bg-gray-50 p-3 font-mono text-xs leading-5 whitespace-pre-wrap text-gray-600">
            {entry?.original ?? "출처의 원본 BibTeX가 없어요 (논문 정보로 만들었어요)."}
          </pre>
        )}

        {entry && (
          <p className="mt-2 text-[11px] leading-4 text-gray-500">
            {KIND[entry.kind]} · 출처: {SOURCE[entry.source]}
            {entry.doi ? ` · DOI ${entry.doi}` : ""}
            {entry.complete === false && <span className="text-amber-700"> · 학회·저널 정보를 확인하지 못했어요(요청 제한). 잠시 뒤 “다시 가져오기”를 눌러 주세요.</span>}
          </p>
        )}
        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!text.trim()}
            onClick={() => copy("bib", text.trim())}
            className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
          >
            {copied === "bib" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} BibTeX 복사
          </button>
          {key && (
            <button type="button" onClick={() => copy("cite", `\\cite{${key}}`)} className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 font-mono text-xs hover:bg-gray-50">
              {copied === "cite" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} \cite{"{"}
              {key}
              {"}"}
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {entry?.edited && !dirty && (
              <button type="button" onClick={() => void run("되돌리는 중…", () => api.saveBibtex(paper.id, null))} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-100">
                <RotateCcw className="size-3.5" /> 원래대로
              </button>
            )}
            <button type="button" title="DOI·arXiv·Semantic Scholar에서 다시 찾기" onClick={() => void run("다시 가져오는 중…", () => api.bibtex(paper.id, true))} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-100">
              {busy && entry ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} 다시 가져오기
            </button>
            {dirty && (
              <button type="button" onClick={() => void run("저장하는 중…", () => api.saveBibtex(paper.id, text))} className="rounded-lg border border-violet-300 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-50">
                고친 내용 저장
              </button>
            )}
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-4 text-gray-400">
          학회명은 약어 없이 전체 이름으로, 학회 논문은 author·title·booktitle·year만, 저널은 volume·number·pages까지, arXiv·OpenReview는 @article로, url은 넣지 않아요. 저장한 수정본은 라이브러리 전체 BibTeX(~/Eclipse/library.bib)에도 들어가요.
        </p>
      </div>
    </div>
  );
}
