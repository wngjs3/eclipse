"use client";

import { ChevronDown, Folder, Layers, Loader2, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import type { PaperMeta } from "@/lib/reader/types";
import { api } from "./client-api";

const leaf = (f: string) => f.slice(f.lastIndexOf("/") + 1);
const depth = (f: string) => f.split("/").length - 1;

/**
 * "라이브러리에 추가": save (favourite) the paper into a folder, optionally creating a folder
 * and editing the document details, in one step.
 */
export function SaveToLibraryDialog({ paper, onClose, onSaved }: { paper: PaperMeta; onClose: () => void; onSaved: (p: PaperMeta) => void }) {
  const [folders, setFolders] = useState<string[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [folder, setFolder] = useState<string | null>(paper.folder ?? null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [title, setTitle] = useState(paper.title);
  const [authors, setAuthors] = useState(paper.authors ?? "");
  const [year, setYear] = useState(paper.year ? String(paper.year) : "");
  const [doi, setDoi] = useState(paper.doi ?? "");
  const [tags, setTags] = useState((paper.tags ?? []).join(", "));
  const [memo, setMemo] = useState(paper.memo ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Loaded once: `onClose` is a new function on every render of the reader (which re-renders constantly
  // while a translation streams), so it must not restart this.
  useEffect(() => {
    void Promise.all([api.folders(), api.listPapers()])
      .then(([fs, ps]) => {
        setFolders(fs);
        const c: Record<string, number> = {};
        for (const p of ps) if (p.folder) c[p.folder] = (c[p.folder] ?? 0) + 1;
        setCounts(c);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const createFolder = async () => {
    const n = name.replace(/\//g, "-").trim();
    setCreating(false);
    setName("");
    if (!n) return;
    const path = folder ? `${folder}/${n}` : n;
    try {
      setFolders(await api.folderAction("create", path));
      setFolder(path);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const save = async (remove = false) => {
    setSaving(true);
    setError(null);
    try {
      const patch: Partial<PaperMeta> = remove
        ? { favorite: false }
        : {
            favorite: true,
            folder,
            title: title.trim() || paper.title,
            ...(title.trim() && title.trim() !== paper.title ? { titleSource: "user" as const } : {}),
            authors: authors.trim(),
            year: /^\d{4}$/.test(year.trim()) ? Number(year.trim()) : null,
            memo: memo.trim(),
            ...(doi.trim() !== (paper.doi ?? "") ? { doi: doi.trim() } : {}),
            tags: tags
              .split(/[,#]/)
              .map((t) => t.trim())
              .filter(Boolean),
          };
      onSaved(await api.updatePaper(paper.id, patch));
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const row = (f: string | null) => {
    const active = folder === f;
    return (
      <button
        key={f ?? "__root"}
        type="button"
        onClick={() => setFolder(f)}
        data-save-folder={f ?? ""}
        className={cn("flex w-full items-center gap-2.5 rounded-lg py-2 pr-3 text-left text-[14px] hover:bg-gray-50", active && "bg-gray-100 hover:bg-gray-100")}
        style={{ paddingLeft: f ? 14 + depth(f) * 18 : 14 }}
      >
        {f ? <Folder className="size-4 shrink-0 fill-gray-800 text-gray-800" /> : <Layers className="size-4 shrink-0 text-gray-500" />}
        <span className={cn("min-w-0 truncate", f ? "font-semibold text-gray-900" : "font-medium text-gray-800")}>{f ? leaf(f) : "라이브러리"}</span>
        {f && counts[f] ? <span className="text-xs text-gray-400">{counts[f]}</span> : null}
      </button>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/30 p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="라이브러리에 추가"
        data-save-dialog
        className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl bg-white p-5 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center">
          <h2 className="text-lg font-bold">라이브러리에 추가</h2>
          <button type="button" aria-label="닫기" onClick={onClose} className="ml-auto rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-5 text-[13px] font-semibold text-gray-700">폴더 선택</div>
        <div className="mt-2 flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2.5 text-[14px] text-gray-700">
          {folder ? <Folder className="size-4 text-gray-400" /> : <Layers className="size-4 text-gray-400" />}
          <span className="truncate">{folder ? folder.split("/").join(" / ") : "라이브러리 (폴더 없음)"}</span>
        </div>

        <div className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-xl border border-gray-200 p-1" style={{ maxHeight: 260 }}>
          <div className="flex items-center">
            <div className="min-w-0 flex-1">{row(null)}</div>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mr-2 flex shrink-0 items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
            >
              <Plus className="size-3.5" /> 새 폴더
            </button>
          </div>
          {creating && (
            <form
              className="px-3 py-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void createFolder();
              }}
            >
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setCreating(false);
                  }
                }}
                placeholder={folder ? `"${leaf(folder)}" 안에 만들 폴더 이름` : "새 폴더 이름"}
                aria-label="새 폴더 이름"
                className="w-full rounded-lg border border-sky-300 px-3 py-1.5 text-[14px] outline-none"
              />
            </form>
          )}
          {folders === null ? (
            <p className="flex items-center gap-2 px-3 py-2 text-xs text-gray-400">
              <Loader2 className="size-3.5 animate-spin" /> 불러오는 중…
            </p>
          ) : (
            folders.map((f) => row(f))
          )}
        </div>

        {/* Tags and memo are what people add while saving, so they're always shown. */}
        <div className="mt-3 grid grid-cols-[56px_1fr] items-center gap-x-3 gap-y-2 px-1 text-[13px]">
              <label htmlFor="sd-tags" className="text-gray-500">
                태그
              </label>
              <input id="sd-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="쉼표로 구분 (예: RAG, 읽을 것)" className="rounded-lg border border-gray-200 px-2.5 py-1.5 outline-none focus:border-violet-400" />
              <label htmlFor="sd-memo" className="self-start pt-1.5 text-gray-500">
                메모
              </label>
              <textarea
                id="sd-memo"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                rows={2}
                placeholder="이 논문이 왜 중요한지, 어디에 쓸지 짧게 적어 두세요"
                className="resize-none rounded-lg border border-gray-200 px-2.5 py-1.5 leading-5 outline-none focus:border-violet-400"
              />
        </div>

        <div className="mt-3 rounded-xl border border-gray-200">
          <button type="button" onClick={() => setEditOpen((v) => !v)} className="flex w-full items-center px-4 py-2.5 text-[14px] font-semibold text-gray-800" aria-expanded={editOpen}>
            문서 정보 <span className="ml-1.5 text-xs font-normal text-gray-400">제목·저자·연도·DOI</span>
            <ChevronDown className={cn("ml-auto size-4 text-gray-400 transition", editOpen && "rotate-180")} />
          </button>
          {editOpen && (
            <div className="grid grid-cols-[56px_1fr] items-center gap-x-3 gap-y-2 border-t border-gray-100 px-4 py-3 text-[13px]">
              <label htmlFor="sd-title" className="text-gray-500">
                제목
              </label>
              <input id="sd-title" value={title} onChange={(e) => setTitle(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 outline-none focus:border-violet-400" />
              <label htmlFor="sd-authors" className="text-gray-500">
                저자
              </label>
              <input id="sd-authors" value={authors} onChange={(e) => setAuthors(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 outline-none focus:border-violet-400" />
              <label htmlFor="sd-year" className="text-gray-500">
                연도
              </label>
              <input id="sd-year" value={year} onChange={(e) => setYear(e.target.value)} inputMode="numeric" className="w-24 rounded-lg border border-gray-200 px-2.5 py-1.5 outline-none focus:border-violet-400" />
              <label htmlFor="sd-doi" className="text-gray-500">
                DOI
              </label>
              <input id="sd-doi" value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1007/… (BibTeX를 정확하게 가져올 때 써요)" className="rounded-lg border border-gray-200 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-violet-400" />
            </div>
          )}
        </div>

        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        <div className="mt-4 flex items-center gap-2">
          {paper.favorite && (
            <button type="button" disabled={saving} onClick={() => void save(true)} className="rounded-lg px-3 py-2 text-[13px] text-red-600 hover:bg-red-50">
              저장 해제
            </button>
          )}
          <button type="button" onClick={onClose} className="ml-auto rounded-lg border border-gray-300 px-4 py-2 text-[13px] font-medium text-gray-700 hover:bg-gray-50">
            취소
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="flex items-center gap-1.5 rounded-lg bg-gray-900 px-4 py-2 text-[13px] font-semibold text-white hover:bg-black disabled:opacity-60"
          >
            {saving && <Loader2 className="size-3.5 animate-spin" />} 저장 후 닫기
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
