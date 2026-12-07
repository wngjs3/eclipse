"use client";

import { Check, Copy, Download, Highlighter, Loader2, RefreshCw, Search, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { Highlight, HighlightColor } from "@/lib/reader/types";
import { HIGHLIGHT_COLORS } from "./highlights";
import { useSettings } from "./settings";
import { AUTO_STYLE, type AutoKind, type AutoPick } from "./useAutoHighlights";

const COLORS = Object.keys(HIGHLIGHT_COLORS) as HighlightColor[];
const KINDS: AutoKind[] = ["novelty", "method", "result"];

type Item =
  | { kind: "manual"; h: Highlight; page: number; text: string; at: string }
  | { kind: "auto"; pick: AutoPick; page: number; text: string; at: string };

function Box({ on, color, onClick, label }: { on: boolean; color?: string; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
        on ? "border-gray-700" : "border-gray-300",
        !color && on && "bg-gray-800 text-white",
      )}
      style={color ? { background: color } : undefined}
    >
      {on && <Check className="size-3" strokeWidth={3} />}
    </button>
  );
}

/** 주석 tab: your highlights and AI highlights in one list, with filters and search. */
export function HighlightsPanel({
  title,
  highlights,
  autoPicks,
  autoBusy,
  autoOn,
  numPages,
  onAutoToggle,
  onAutoAll,
  onAutoRegenerate,
  onDeleteAuto,
  onJumpAuto,
  onUpdateHighlight,
  onDeleteHighlight,
  onJumpHighlight,
}: {
  title: string;
  highlights: Highlight[];
  autoPicks: Record<number, AutoPick[]>;
  autoBusy: Set<number>;
  autoOn: boolean;
  numPages: number;
  onAutoToggle: () => void;
  onAutoAll: () => void;
  onAutoRegenerate: () => void;
  onDeleteAuto: (page: number, s: string) => void;
  onJumpAuto: (page: number, pick: AutoPick) => void;
  onUpdateHighlight: (id: string, patch: Partial<Highlight>) => void;
  onDeleteHighlight: (id: string) => void;
  onJumpHighlight: (h: Highlight) => void;
}) {
  const { settings, update } = useSettings();
  const [colors, setColors] = useState<Set<HighlightColor>>(new Set(COLORS));
  const [q, setQ] = useState("");
  const [copied, setCopied] = useState(false);
  const kinds = new Set(settings.autoKinds);
  const showAuto = settings.autoHighlightShow;

  const items = useMemo<Item[]>(() => {
    const manual: Item[] = highlights.map((h) => ({ kind: "manual", h, page: h.page, text: h.text, at: h.createdAt }));
    const auto: Item[] = Object.entries(autoPicks).flatMap(([p, list]) =>
      list.map((pick) => ({ kind: "auto" as const, pick, page: Number(p), text: pick.s, at: pick.at ?? "" })),
    );
    return [...manual, ...auto].sort((a, b) => a.page - b.page);
  }, [highlights, autoPicks]);

  const needle = q.trim().toLowerCase();
  const shown = items.filter((it) => {
    if (it.kind === "manual" && !colors.has(it.h.color)) return false;
    if (it.kind === "auto" && (!showAuto || !kinds.has(it.pick.k))) return false;
    if (!needle) return true;
    return (it.text + (it.kind === "manual" ? ` ${it.h.note}` : ` ${it.pick.why}`)).toLowerCase().includes(needle);
  });

  const markdown = [
    `# ${title} — 하이라이트`,
    "",
    ...shown.map((it) =>
      it.kind === "manual"
        ? `- (p.${it.page}) ${it.text}${it.h.note ? `\n  - 메모: ${it.h.note.replace(/\n/g, " ")}` : ""}`
        : `- (p.${it.page}, ${AUTO_STYLE[it.pick.k].label}) ${it.text}`,
    ),
  ].join("\n");

  const allColors = colors.size === COLORS.length;
  const toggleKind = (k: AutoKind) =>
    update({ autoKinds: kinds.has(k) ? settings.autoKinds.filter((x) => x !== k) : [...settings.autoKinds, k] });
  const autoDone = Object.keys(autoPicks).length;

  return (
    <div className="flex h-full flex-col" data-highlights-panel>
      <div className="shrink-0 space-y-2.5 border-b border-gray-100 px-4 pt-3 pb-3">
        <div className="flex items-center">
          <h2 className="text-[15px] font-bold">하이라이트</h2>
          <span className="ml-1.5 text-xs text-gray-400">{shown.length}</span>
          <button
            type="button"
            title="마크다운으로 복사"
            aria-label="하이라이트 복사"
            onClick={() =>
              void navigator.clipboard.writeText(markdown).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              })
            }
            className="ml-auto rounded-md p-1.5 text-gray-500 hover:bg-gray-100"
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          </button>
          <button
            type="button"
            title="마크다운 파일로 내보내기"
            aria-label="하이라이트 내보내기"
            onClick={() => {
              const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = `${title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80)} - 하이라이트.md`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100"
          >
            <Download className="size-4" />
          </button>
        </div>
        <div className="flex items-center gap-2 text-[13px]">
          <Box on={allColors} label="전체 색" onClick={() => setColors(allColors ? new Set() : new Set(COLORS))} />
          <span>전체</span>
          <div className="ml-auto flex gap-1.5">
            {COLORS.map((c) => (
              <Box
                key={c}
                on={colors.has(c)}
                color={HIGHLIGHT_COLORS[c].fill}
                label={`${HIGHLIGHT_COLORS[c].label} 하이라이트 보기`}
                onClick={() =>
                  setColors((s) => {
                    const n = new Set(s);
                    if (n.has(c)) n.delete(c);
                    else n.add(c);
                    return n;
                  })
                }
              />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-gray-100 pt-2.5 text-[13px]">
          <Box on={showAuto} label="자동 하이라이트 보기" onClick={() => update({ autoHighlightShow: !showAuto })} />
          <span>자동 하이라이트</span>
          <Box on={settings.autoLabels} label="페이지에 라벨 표시" onClick={() => update({ autoLabels: !settings.autoLabels })} />
          <span>라벨</span>
          <div className="ml-auto flex items-center gap-1.5">
            {KINDS.map((k) => (
              <label key={k} className="flex items-center gap-1">
                <Box on={kinds.has(k)} label={`${AUTO_STYLE[k].label} 보기`} onClick={() => toggleKind(k)} />
                <span className="rounded-full px-2 py-0.5 text-xs" style={{ background: AUTO_STYLE[k].fill }}>
                  {AUTO_STYLE[k].label}
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Sparkles className="size-3.5 text-violet-600" />
          {autoOn ? (
            <>
              AI 하이라이트 {autoDone}/{numPages}쪽
              {autoBusy.size > 0 && <Loader2 className="size-3.5 animate-spin" />}
              {autoDone < numPages && (
                <button type="button" onClick={onAutoAll} className="font-medium text-violet-700 hover:underline">
                  모든 페이지
                </button>
              )}
            </>
          ) : (
            <button type="button" onClick={onAutoToggle} className="font-medium text-violet-700 hover:underline">
              AI 자동 하이라이트 시작
            </button>
          )}
          {autoDone > 0 && (
            <button type="button" title="AI 하이라이트 다시 생성" aria-label="AI 하이라이트 다시 생성" onClick={onAutoRegenerate} className="ml-auto rounded p-1 hover:bg-gray-100">
              <RefreshCw className="size-3.5" />
            </button>
          )}
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-gray-200 px-2.5 py-1.5 focus-within:border-violet-400">
          <Search className="size-4 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="검색" aria-label="하이라이트 검색" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown.length === 0 ? (
          <p className="p-5 text-sm leading-6 text-gray-500">
            {items.length === 0 ? (
              <>
                아직 하이라이트가 없어요. 본문을 드래그한 뒤 색을 눌러 <b>하이라이트</b>하거나, 상단 <b>자동 하이라이트</b>로 AI가 핵심 문장을
                표시하게 해 보세요.
              </>
            ) : (
              "조건에 맞는 하이라이트가 없어요."
            )}
          </p>
        ) : (
          shown.map((it) => {
            const color = it.kind === "manual" ? HIGHLIGHT_COLORS[it.h.color].fill : AUTO_STYLE[it.pick.k].fill;
            const key = it.kind === "manual" ? it.h.id : `auto-${it.page}-${it.pick.s.slice(0, 40)}`;
            return (
              <div key={key} data-hl-item={it.kind} className="border-b border-gray-200 px-4 py-3.5 hover:bg-gray-50/70">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-black/10" style={{ background: color }}>
                    {it.kind === "auto" ? <Sparkles className="size-3.5 text-gray-700" /> : <Highlighter className="size-3.5 text-gray-700" />}
                  </span>
                  <button
                    type="button"
                    onClick={() => (it.kind === "manual" ? onJumpHighlight(it.h) : onJumpAuto(it.page, it.pick))}
                    className="min-w-0 flex-1 text-left"
                  >
                    {it.at && <span className="block text-xs text-gray-500">{new Date(it.at).toLocaleString()}</span>}
                    <span className="block text-xs text-gray-700">
                      Page <b>{it.page}</b>
                      {it.kind === "auto" && <span className="ml-2">{AUTO_STYLE[it.pick.k].label}</span>}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="하이라이트 삭제"
                    onClick={() => (it.kind === "manual" ? onDeleteHighlight(it.h.id) : onDeleteAuto(it.page, it.pick.s))}
                    className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => (it.kind === "manual" ? onJumpHighlight(it.h) : onJumpAuto(it.page, it.pick))}
                  className="mt-2 block w-full text-left text-[14px] leading-6 text-gray-900"
                >
                  {it.text}
                </button>
                {it.kind === "auto" && it.pick.why && <p className="mt-1 text-xs text-gray-500">{it.pick.why}</p>}
                {it.kind === "manual" && (
                  <textarea
                    defaultValue={it.h.note}
                    onBlur={(e) => e.target.value !== it.h.note && onUpdateHighlight(it.h.id, { note: e.target.value })}
                    placeholder="메모 추가…"
                    rows={it.h.note ? 2 : 1}
                    className="mt-2 w-full resize-none rounded-lg border border-transparent bg-gray-50 px-2 py-1.5 text-[13px] outline-none focus:border-violet-300 focus:bg-white"
                  />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
