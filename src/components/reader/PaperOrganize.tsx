"use client";

import { Check, Folder, FolderPlus, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { PaperMeta } from "@/lib/reader/types";
import { api } from "./client-api";

/** Favourite star and folder picker for the open paper (same data as the library). */
export function PaperOrganize({ paper, onChange }: { paper: PaperMeta; onChange: (p: PaperMeta) => void }) {
  const [open, setOpen] = useState(false);
  const [folders, setFolders] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    void api.folders().then(setFolders).catch(() => undefined);
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const patch = async (p: Partial<PaperMeta>) => {
    onChange({ ...paper, ...p });
    const saved = await api.updatePaper(paper.id, p).catch(() => null);
    if (saved) onChange(saved);
  };

  const create = async () => {
    const n = name.replace(/\//g, "-").trim();
    if (!n) return setCreating(false);
    const path = paper.folder ? `${paper.folder}/${n}` : n;
    // A new folder is created under the paper's current folder, and the paper moves into it.
    setFolders(await api.folderAction("create", path).catch(() => folders));
    await patch({ folder: path });
    setName("");
    setCreating(false);
  };

  const leaf = paper.folder ? paper.folder.slice(paper.folder.lastIndexOf("/") + 1) : null;

  return (
    <div className="flex shrink-0 items-center gap-0.5" ref={ref}>
      <button
        type="button"
        title={paper.favorite ? "즐겨찾기 해제" : "즐겨찾기"}
        aria-label={paper.favorite ? "즐겨찾기 해제" : "즐겨찾기"}
        aria-pressed={!!paper.favorite}
        onClick={() => void patch({ favorite: !paper.favorite })}
        className={cn("rounded-lg p-1.5 hover:bg-gray-100", paper.favorite ? "text-amber-400" : "text-gray-400")}
      >
        <Star className={cn("size-4", paper.favorite && "fill-current")} />
      </button>
      <div className="relative">
        <button
          type="button"
          title="폴더에 보관"
          aria-label="폴더에 보관"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "flex max-w-40 items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs hover:bg-gray-100",
            leaf ? "text-gray-700" : "text-gray-400",
          )}
        >
          <Folder className="size-4 shrink-0" />
          {leaf && <span className="truncate max-lg:hidden">{leaf}</span>}
        </button>
        {open && (
          <div className="absolute top-full left-0 z-50 mt-1 w-64 rounded-xl border border-gray-200 bg-white p-1 text-[13px] shadow-lg" data-folder-menu>
            <div className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-gray-400">폴더에 보관</div>
            <div className="max-h-72 overflow-y-auto">
              {[null, ...folders].map((f) => (
                <button
                  key={f ?? "__none"}
                  type="button"
                  onClick={() => {
                    void patch({ folder: f });
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-gray-800 hover:bg-gray-100"
                  style={{ paddingLeft: f ? 10 + (f.split("/").length - 1) * 14 : 10 }}
                >
                  <Folder className={cn("size-3.5 shrink-0", f ? "text-gray-400" : "text-gray-300")} />
                  <span className="min-w-0 flex-1 truncate">{f ? f.slice(f.lastIndexOf("/") + 1) : "폴더 없음"}</span>
                  {(paper.folder ?? null) === f && <Check className="size-3.5 text-violet-600" />}
                </button>
              ))}
            </div>
            <div className="mt-1 border-t border-gray-100 pt-1">
              {creating ? (
                <form
                  className="px-1 py-0.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void create();
                  }}
                >
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={paper.folder ? `"${leaf}" 안에 새 폴더` : "새 폴더 이름"}
                    aria-label="새 폴더 이름"
                    className="w-full rounded-md border border-violet-300 px-2 py-1 outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-violet-700 hover:bg-violet-50"
                >
                  <FolderPlus className="size-3.5" /> 새 폴더 만들어 보관
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
