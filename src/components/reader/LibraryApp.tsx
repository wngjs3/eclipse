"use client";

import { FileText, Link2, Loader2, Pencil, Search, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { PaperMeta } from "@/lib/reader/types";
import { api } from "./client-api";
import { EclipseLogo } from "./EclipseLogo";
import { ProviderControls } from "./ProviderControls";
import { SettingsProvider, themeProps, useSettings } from "./settings";
import "./reader.css";

export function LibraryApp() {
  return (
    <SettingsProvider>
      <Library />
    </SettingsProvider>
  );
}

function Library() {
  const router = useRouter();
  const { settings } = useSettings();
  const [papers, setPapers] = useState<PaperMeta[] | null>(null);
  const [query, setQuery] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(() => {
    api
      .listPapers()
      .then(setPapers)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(refresh, [refresh]);

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (list.length === 0) return setError("PDF 파일만 추가할 수 있어요.");
    setError(null);
    for (const [i, f] of list.entries()) {
      setBusy(`업로드 중 ${i + 1}/${list.length}: ${f.name}`);
      try {
        await api.uploadPaper(f);
      } catch (e) {
        setError(`${f.name}: ${(e as Error).message}`);
      }
    }
    setBusy(null);
    refresh();
  };

  const importUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy("PDF 내려받는 중…");
    setError(null);
    try {
      const meta = await api.importUrl(url.trim());
      setUrl("");
      router.push(`/paper/${meta.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const filtered = (papers ?? []).filter((p) => p.title.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div
      {...themeProps(settings)}
      className="reader-root min-h-dvh bg-[#f7f8fa]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void uploadFiles(e.dataTransfer.files);
      }}
    >
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-5">
          <EclipseLogo />
          <span className="text-sm text-gray-400 max-sm:hidden">내 논문 라이브러리</span>
          <div className="ml-auto">
            <ProviderControls />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        <section
          className={cn(
            "rounded-2xl border-2 border-dashed bg-white p-6 transition-colors",
            dragOver ? "border-violet-400 bg-violet-50" : "border-gray-200",
          )}
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#2e2e2e] px-5 py-3 text-sm font-semibold text-white hover:bg-black"
            >
              <Upload className="size-4" /> PDF 올리기
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void uploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <span className="text-center text-sm text-gray-400">또는</span>
            <form onSubmit={importUrl} className="flex flex-1 items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 focus-within:border-violet-400">
              <Link2 className="size-4 shrink-0 text-gray-400" />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="arXiv 링크·ID(예: 2401.12345) 또는 PDF URL"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
              <button type="submit" className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700">
                가져오기
              </button>
            </form>
          </div>
          <p className="mt-3 text-xs text-gray-400">
            PDF를 이 화면에 끌어다 놓아도 돼요. 파일과 요약·번역·채팅 기록은 이 컴퓨터의 <code>.eclipse</code> 폴더에 저장됩니다.
          </p>
          {busy && (
            <p className="mt-3 flex items-center gap-2 text-sm text-gray-600">
              <Loader2 className="size-4 animate-spin" /> {busy}
            </p>
          )}
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        </section>

        <div className="mt-8 flex items-center gap-3">
          <h2 className="text-lg font-semibold">논문 {papers ? `(${papers.length})` : ""}</h2>
          <div className="ml-auto flex w-64 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5">
            <Search className="size-4 text-gray-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="제목 검색"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
        </div>

        {papers === null ? (
          <p className="mt-6 flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="size-4 animate-spin" /> 불러오는 중…
          </p>
        ) : filtered.length === 0 ? (
          <p className="mt-10 text-center text-sm text-gray-500">
            {papers.length === 0 ? "아직 논문이 없어요. PDF를 올리거나 arXiv 링크를 붙여넣어 보세요." : "검색 결과가 없어요."}
          </p>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => (
              <PaperCard key={p.id} paper={p} onChanged={refresh} />
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function PaperCard({ paper, onChanged }: { paper: PaperMeta; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(paper.title);
  const progress = paper.pages > 0 ? Math.round((paper.lastPage / paper.pages) * 100) : 0;
  return (
    <li className="group relative flex flex-col rounded-xl border border-gray-200 bg-white p-4 transition-shadow hover:shadow-md">
      <div className="flex items-start gap-3">
        <FileText className="mt-0.5 size-5 shrink-0 text-violet-500" />
        {editing ? (
          <form
            className="flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              void api.updatePaper(paper.id, { title }).then(() => {
                setEditing(false);
                onChanged();
              });
            }}
          >
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setEditing(false)}
              className="w-full rounded border border-violet-300 px-2 py-1 text-sm outline-none"
            />
          </form>
        ) : (
          <Link href={`/paper/${paper.id}`} className="line-clamp-3 flex-1 text-sm leading-5 font-semibold text-gray-900 after:absolute after:inset-0 hover:text-violet-700">
            {paper.title}
          </Link>
        )}
      </div>
      <div className="mt-auto pt-4 text-xs text-gray-500">
        <div className="flex items-center gap-2">
          <span>{paper.pages ? `${paper.pages}쪽` : "처음 열 때 분석"}</span>
          <span>·</span>
          <span>추가 {new Date(paper.addedAt).toLocaleDateString()}</span>
          {paper.lastOpenedAt && (
            <>
              <span>·</span>
              <span>{paper.lastPage}쪽까지 읽음</span>
            </>
          )}
        </div>
        {paper.pages > 0 && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-violet-500" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
      <div className="absolute top-2 right-2 z-10 hidden gap-1 group-hover:flex">
        <button
          type="button"
          aria-label="제목 수정"
          onClick={() => setEditing(true)}
          className="rounded-md bg-white p-1.5 text-gray-500 shadow-sm hover:text-gray-900"
        >
          <Pencil className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="삭제"
          onClick={() => {
            if (confirm(`"${paper.title}"을(를) 삭제할까요? 요약·번역·채팅 기록도 함께 지워져요.`)) {
              void api.deletePaper(paper.id).then(onChanged);
            }
          }}
          className="rounded-md bg-white p-1.5 text-gray-500 shadow-sm hover:text-red-600"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
