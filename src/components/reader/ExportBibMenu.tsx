"use client";

import { Check, Copy, Download, FileCode2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { api } from "./client-api";

/** Export the papers in the current view (all / folder / favorites / tag / search) as one .bib file. */
export function ExportBibMenu({ ids, name }: { ids: string[]; name: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ bib: string; count: number; missing: number; libraryFile: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const build = async () => {
    setOpen(true);
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.exportBib(ids));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    if (!result) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([result.bib], { type: "application/x-bibtex;charset=utf-8" }));
    a.download = `${name.replace(/[\\/:*?"<>|]/g, "_") || "references"}.bib`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={ids.length === 0}
        onClick={() => (open ? setOpen(false) : void build())}
        title="지금 보이는 논문들의 BibTeX를 .bib 파일로"
        className={cn(
          "flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50",
          open && "bg-gray-50",
        )}
      >
        <FileCode2 className="size-4" /> .bib 내보내기
      </button>
      {open && (
        <div data-export-bib className="absolute top-full right-0 z-40 mt-2 w-80 rounded-2xl border border-gray-200 bg-white p-3.5 text-[13px] shadow-[0_16px_48px_-12px_rgba(0,0,0,0.3)]">
          <p className="font-semibold">{name} · BibTeX</p>
          {busy ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-gray-500">
              <Loader2 className="size-3.5 animate-spin" /> {ids.length}편의 BibTeX를 모으는 중… (처음엔 논문마다 몇 초씩 걸려요)
            </p>
          ) : error ? (
            <p className="mt-2 text-xs text-red-600">{error}</p>
          ) : result ? (
            <>
              <p className="mt-1 text-xs text-gray-500">
                {result.count}편{result.missing ? ` · ${result.missing}편은 찾지 못했어요` : ""}
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={download} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-700">
                  <Download className="size-3.5" /> .bib 파일 받기
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard.writeText(result.bib).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1200);
                    })
                  }
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-gray-200 py-2 text-xs hover:bg-gray-50"
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} 전체 복사
                </button>
              </div>
              <p className="mt-3 text-[11px] leading-4 text-gray-500">
                라이브러리 전체는 <span className="font-mono break-all text-gray-700">{result.libraryFile}</span> 에 늘 최신으로 저장돼요. LaTeX(Overleaf 제외) 프로젝트에서 이 파일을 연결해 두면 따로 내보낼 필요가 없어요.
              </p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
