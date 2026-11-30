"use client";

import {
  ArrowUp,
  BookMarked,
  ChevronDown,
  ChevronsUpDown,
  Copy,
  Highlighter,
  NotebookPen,
  Network,
  Eye,
  PenLine,
  History,
  Loader2,
  MessageSquare,
  PanelBottom,
  PanelRight,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { ExplanationEntry, Highlight, PaperLookup, Reference, ReferenceList } from "@/lib/reader/types";
import { CitationCard, refKey } from "./CitationCard";
import { HIGHLIGHT_COLORS } from "./highlights";
import { Markdown } from "./Markdown";
import { formatMathForCopy, useSettings } from "./settings";
import { useConnectState } from "./ConnectPanel";
import type { ChatState, SummaryState } from "./usePanelState";
import { api } from "./client-api";
import { AUTO_STYLE, type AutoKind, type AutoPick } from "./useAutoHighlights";

export type PanelTab = "summary" | "chat" | "notes" | "note" | "references" | "related" | "history";

export const PANEL_TABS: { id: PanelTab; label: string; icon: typeof Sparkles }[] = [
  { id: "summary", label: "요약", icon: Sparkles },
  { id: "chat", label: "채팅", icon: MessageSquare },
  { id: "notes", label: "주석", icon: Highlighter },
  { id: "note", label: "노트", icon: NotebookPen },
  { id: "references", label: "참고문헌", icon: BookMarked },
  { id: "related", label: "관련 논문", icon: Network },
  { id: "history", label: "기록", icon: History },
];

interface Props {
  paperId: string;
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  page: number;
  numPages: number;
  textReady: boolean;
  history: ExplanationEntry[];
  onDeleteHistory: (id: string) => void;
  onJump: (page: number) => void;
  chatSeed: string | null;
  onChatSeedUsed: () => void;
  summaryState: SummaryState;
  chatState: ChatState;
  highlights: Highlight[];
  onUpdateHighlight: (id: string, patch: Partial<Highlight>) => void;
  onDeleteHighlight: (id: string) => void;
  onJumpHighlight: (h: Highlight) => void;
  autoOn: boolean;
  autoPicks: Record<number, AutoPick[]>;
  autoBusy: Set<number>;
  onAutoToggle: () => void;
  onAutoAll: () => void;
  onAutoRegenerate: () => void;
  onJumpAuto: (page: number, pick: AutoPick) => void;
  references: ReferenceList | null;
  refSummaries: Record<string, string>;
  onRefSummary: (key: string, text: string) => void;
  position: "right" | "bottom";
  onTogglePosition: () => void;
}

export function SidePanel(props: Props) {
  const { tab, onTab, position, onTogglePosition } = props;
  const bottom = position === "bottom";
  const { settings, update } = useSettings();
  const [size, setSize] = useState<number | null>(null); // live size while dragging
  const current = size ?? (bottom ? settings.panelHeight : settings.panelWidth);

  /** Drag the panel's inner edge to resize it (width on the right, height at the bottom). */
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const start = bottom ? e.clientY : e.clientX;
    const base = current;
    const max = bottom ? window.innerHeight * 0.8 : Math.min(1000, window.innerWidth * 0.7);
    const min = bottom ? 160 : 300;
    let last = base;
    const move = (ev: PointerEvent) => {
      const delta = start - (bottom ? ev.clientY : ev.clientX);
      last = Math.round(Math.max(min, Math.min(max, base + delta)));
      setSize(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      update(bottom ? { panelHeight: last } : { panelWidth: last });
      setSize(null);
    };
    document.body.style.cursor = bottom ? "row-resize" : "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <aside
      className={cn(
        "relative flex shrink-0 flex-col bg-white",
        bottom ? "w-full border-t border-gray-200" : "h-full border-l border-gray-200",
      )}
      style={bottom ? { height: current } : { width: current }}
    >
      <div
        role="separator"
        aria-orientation={bottom ? "horizontal" : "vertical"}
        aria-label="패널 크기 조절"
        title="끌어서 크기 조절 · 더블클릭하면 기본 크기"
        onPointerDown={startResize}
        onDoubleClick={() => update(bottom ? { panelHeight: 380 } : { panelWidth: 420 })}
        className={cn(
          "group absolute z-20 flex items-center justify-center",
          bottom ? "inset-x-0 -top-1.5 h-3 cursor-row-resize" : "inset-y-0 -left-1.5 w-3 cursor-col-resize",
        )}
      >
        <span
          className={cn(
            "rounded-full bg-gray-300 opacity-0 transition-opacity group-hover:opacity-100",
            size !== null && "bg-violet-500 opacity-100",
            bottom ? "h-1 w-10" : "h-10 w-1",
          )}
        />
      </div>
      <div className="flex h-11 shrink-0 items-center gap-0.5 border-b border-gray-100 px-2">
        {PANEL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.label}
            onClick={() => onTab(t.id)}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] transition-colors",
              tab === t.id ? "bg-violet-50 font-semibold text-violet-700" : "text-gray-500 hover:bg-gray-100",
            )}
          >
            <t.icon className="size-4" />
            <span className={cn(tab !== t.id && !bottom && "sr-only")}>{t.label}</span>
          </button>
        ))}
        <button
          type="button"
          title={bottom ? "사이드바를 오른쪽으로 보내기" : "사이드바를 아래로 보내기"}
          aria-label={bottom ? "사이드바를 오른쪽으로 보내기" : "사이드바를 아래로 보내기"}
          onClick={onTogglePosition}
          className="ml-auto rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
        >
          {bottom ? <PanelRight className="size-4" /> : <PanelBottom className="size-4" />}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {tab === "summary" && <SummaryTab {...props} />}
        {tab === "chat" && <ChatTab {...props} />}
        {tab === "notes" && <NotesTab {...props} />}
        {tab === "note" && <NoteTab {...props} />}
        {tab === "references" && <ReferencesTab {...props} />}
        {tab === "related" && <RelatedTab {...props} />}
        {tab === "history" && <HistoryTab {...props} />}
      </div>
    </aside>
  );
}

function NeedsText() {
  return (
    <p className="flex items-center gap-2 p-5 text-sm text-gray-500">
      <Loader2 className="size-4 animate-spin" /> 논문 텍스트를 추출하는 중입니다…
    </p>
  );
}

// ---------- summary tab: keyword dictionary · 3-line summary · detailed summary ----------

function SummaryTab({ textReady, summaryState: st, onJump }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  if (!textReady) return <NeedsText />;
  if (!st.loaded) return null;
  const { keywords, tldr, summary, busy, errors, run, stop } = st;
  const nothing = !keywords?.length && !tldr && !summary && !Object.values(busy).some(Boolean);
  if (nothing)
    return (
      <div className="flex flex-col items-start gap-3 px-5 py-8">
        <p className="text-sm leading-6 text-gray-600">
          논문 전체를 읽고 <b>키워드 사전</b>, <b>3줄 요약</b>, <b>상세 요약</b>(문제·방법·결과·한계)을 만들어요. 결과는 로컬에 저장돼요.
        </p>
        {Object.values(errors).some(Boolean) && <p className="text-xs text-red-600">{Object.values(errors).find(Boolean)}</p>}
        <button
          type="button"
          onClick={() => (["keywords", "tldr", "summary"] as const).forEach((x) => void run(x))}
          className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
        >
          <Sparkles className="size-4" /> 요약 생성
        </button>
      </div>
    );

  const sel = keywords?.find((k) => k.term === selected) ?? null;
  return (
    <div className="h-full space-y-1 overflow-y-auto px-3 py-3">
      <Section
        title="키워드 사전"
        busy={busy.keywords}
        error={errors.keywords}
        copyText={keywords?.map((k) => `${k.term}: ${k.definition}`).join("\n")}
        onRegenerate={() => void run("keywords")}
        onStop={() => stop("keywords")}
        empty={!keywords?.length}
      >
        <div className="flex flex-wrap gap-1.5">
          {keywords?.map((k) => (
            <button
              key={k.term}
              type="button"
              onClick={() => setSelected((v) => (v === k.term ? null : k.term))}
              className={cn(
                "rounded-full px-3 py-1 text-[13px] transition-colors",
                selected === k.term ? "bg-violet-600 text-white" : "bg-gray-100 text-gray-800 hover:bg-gray-200",
              )}
            >
              {k.term}
            </button>
          ))}
        </div>
        {sel && (
          <div className="mt-2 rounded-lg border border-violet-100 bg-violet-50/60 px-3 py-2 text-[13px] leading-6">
            <span className="font-semibold">{sel.term}</span> — {sel.definition}
          </div>
        )}
      </Section>
      <Section
        title="3줄 요약"
        busy={busy.tldr}
        error={errors.tldr}
        copyText={tldr ?? undefined}
        onRegenerate={() => void run("tldr")}
        onStop={() => stop("tldr")}
        empty={!tldr}
      >
        <Markdown className={cn("text-[14px]", busy.tldr && "reader-caret")}>{tldr ?? ""}</Markdown>
      </Section>
      <Section
        title="요약"
        busy={busy.summary}
        error={errors.summary}
        copyText={summary ?? undefined}
        onRegenerate={() => void run("summary")}
        onStop={() => stop("summary")}
        empty={!summary}
      >
        <Markdown className={cn(busy.summary && "reader-caret")} onPage={onJump}>
          {summary ?? ""}
        </Markdown>
      </Section>
    </div>
  );
}

function Section({
  title,
  busy,
  error,
  copyText,
  onRegenerate,
  onStop,
  empty,
  children,
}: {
  title: string;
  busy: boolean;
  error?: string;
  copyText?: string;
  onRegenerate: () => void;
  onStop: () => void;
  empty: boolean;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const { settings } = useSettings();
  const [overflow, setOverflow] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const check = () => setOverflow(el.scrollHeight > 200);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsed, empty]);

  return (
    <section className="rounded-xl px-2 py-2">
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setCollapsed((v) => !v)} className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[15px] font-semibold">
          <ChevronDown className={cn("size-4 text-gray-400 transition-transform", collapsed && "-rotate-90")} />
          {title}
        </button>
        <div className="ml-auto flex items-center gap-0.5">
          {busy ? (
            <button type="button" onClick={onStop} title="중지" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100">
              <Square className="size-3.5" />
            </button>
          ) : (
            <>
              {copyText && (
                <button
                  type="button"
                  title="복사"
                  onClick={() =>
                    void navigator.clipboard.writeText(formatMathForCopy(copyText, settings.mathCopy)).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1200);
                    })
                  }
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  {copied ? <span className="text-[11px]">복사됨</span> : <Copy className="size-3.5" />}
                </button>
              )}
              <button type="button" title="다시 생성" onClick={onRegenerate} className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                <RefreshCw className="size-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
      {!collapsed && (
        <div className="relative mt-2 px-1">
          {empty ? (
            busy ? (
              <p className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 className="size-4 animate-spin" /> 생성 중…
              </p>
            ) : (
              <button type="button" onClick={onRegenerate} className="text-sm font-medium text-violet-700">
                생성하기
              </button>
            )
          ) : (
            <>
              <div ref={bodyRef} className={cn(!expanded && "max-h-[200px] overflow-hidden")}>
                {children}
              </div>
              {overflow && (
                <>
                  {!expanded && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white to-transparent" />}
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    className="absolute right-2 bottom-1 flex items-center gap-1 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-medium text-gray-700 shadow-sm"
                    style={expanded ? { position: "static", marginTop: 8, marginLeft: "auto" } : undefined}
                  >
                    {expanded ? "접기" : "전체 보기"} <ChevronsUpDown className="size-3" />
                  </button>
                </>
              )}
            </>
          )}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </div>
      )}
    </section>
  );
}

// ---------- notes tab: highlights + memos ----------

function AutoSection({ autoOn, autoPicks, autoBusy, onAutoToggle, onAutoAll, onAutoRegenerate, onJumpAuto, numPages, textReady }: Props) {
  const [filter, setFilter] = useState<AutoKind | "all">("all");
  const [open, setOpen] = useState(true);
  const done = Object.keys(autoPicks).length;
  const all = Object.entries(autoPicks)
    .flatMap(([p, list]) => list.map((pick) => ({ page: Number(p), pick })))
    .sort((a, b) => a.page - b.page);
  const shown = filter === "all" ? all : all.filter((x) => x.pick.k === filter);
  return (
    <div className="shrink-0 border-b border-gray-100 px-4 py-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-[13px] font-semibold text-gray-800">
          <Sparkles className="size-3.5 text-violet-600" /> AI 하이라이트
          <ChevronDown className={cn("size-3.5 text-gray-400 transition", !open && "-rotate-90")} />
        </button>
        <span className="text-xs text-gray-400">
          {done}/{numPages}쪽{autoBusy.size > 0 && " · 분석 중"}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={autoOn}
          aria-label="자동 하이라이트"
          disabled={!textReady}
          onClick={onAutoToggle}
          className={cn("relative ml-auto h-5 w-9 rounded-full transition disabled:opacity-40", autoOn ? "bg-violet-600" : "bg-gray-300")}
        >
          <span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition-all", autoOn ? "left-[18px]" : "left-0.5")} />
        </button>
      </div>
      {open && (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            {(["all", "novelty", "method", "result"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={cn(
                  "flex items-center gap-1 rounded-full border px-2 py-0.5",
                  filter === k ? "border-violet-300 bg-violet-50 text-violet-700" : "border-gray-200 text-gray-600 hover:bg-gray-50",
                )}
              >
                {k !== "all" && <span className="size-2 rounded-full" style={{ background: AUTO_STYLE[k].dot }} />}
                {k === "all" ? "전체" : AUTO_STYLE[k].label}
                <span className="text-gray-400">{k === "all" ? all.length : all.filter((x) => x.pick.k === k).length}</span>
              </button>
            ))}
            <button type="button" disabled={!textReady || done >= numPages} onClick={onAutoAll} className="ml-auto rounded-md px-1.5 py-0.5 text-violet-700 hover:bg-violet-50 disabled:opacity-40">
              모든 페이지
            </button>
            <button type="button" title="다시 생성" aria-label="AI 하이라이트 다시 생성" disabled={done === 0} onClick={onAutoRegenerate} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-40">
              <RefreshCw className="size-3.5" />
            </button>
          </div>
          {!autoOn && all.length === 0 ? (
            <p className="mt-2 text-xs leading-5 text-gray-500">켜면 읽는 페이지마다 AI가 핵심 문장을 새로움·방법·결과 색으로 표시해요.</p>
          ) : (
            <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
              {shown.map(({ page, pick }, i) => (
                <li key={`${page}-${i}`}>
                  <button
                    type="button"
                    onClick={() => onJumpAuto(page, pick)}
                    className="block w-full rounded-lg border-l-[3px] bg-gray-50 px-2.5 py-1.5 text-left hover:bg-gray-100"
                    style={{ borderColor: AUTO_STYLE[pick.k].dot }}
                  >
                    <span className="text-[11px] text-gray-500">
                      p.{page} · {AUTO_STYLE[pick.k].label}
                      {pick.why && ` — ${pick.why}`}
                    </span>
                    <span className="mt-0.5 line-clamp-3 block text-[13px] leading-5 text-gray-800">{pick.s}</span>
                  </button>
                </li>
              ))}
              {autoBusy.size > 0 && (
                <li className="flex items-center gap-1.5 px-1 text-xs text-gray-500">
                  <Loader2 className="size-3.5 animate-spin" /> p.{[...autoBusy].join(", ")} 분석 중…
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function NotesTab(props: Props) {
  const { highlights, onUpdateHighlight, onDeleteHighlight, onJumpHighlight } = props;
  const [copied, setCopied] = useState(false);
  const list = [...highlights].sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));
  if (list.length === 0)
    return (
      <div className="flex h-full flex-col">
        <AutoSection {...props} />
        <p className="p-5 text-sm leading-6 text-gray-500">
          아직 주석이 없어요. 본문을 드래그한 뒤 색을 눌러 <b>하이라이트</b>하거나 <b>메모</b>를 남겨 보세요.
        </p>
      </div>
    );
  const markdown = list
    .map((h) => `- (p.${h.page}) ${h.text}${h.note ? `\n  - 메모: ${h.note.replace(/\n/g, " ")}` : ""}`)
    .join("\n");
  return (
    <div className="flex h-full flex-col">
      <AutoSection {...props} />
      <div className="flex shrink-0 items-center border-b border-gray-100 px-4 py-2 text-xs text-gray-500">
        하이라이트 {list.length}개 · 메모 {list.filter((h) => h.note).length}개
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(markdown).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            })
          }
          className="ml-auto flex items-center gap-1 rounded-md px-2 py-1 hover:bg-gray-100"
        >
          <Copy className="size-3.5" /> {copied ? "복사됨" : "마크다운으로 복사"}
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {list.map((h) => (
          <div key={h.id} className="rounded-xl border border-gray-200 p-3">
            <div className="mb-1.5 flex items-center gap-2 text-xs text-gray-500">
              <span className="size-2.5 rounded-full" style={{ background: HIGHLIGHT_COLORS[h.color].dot }} />
              <button type="button" onClick={() => onJumpHighlight(h)} className="font-medium hover:text-violet-700 hover:underline">
                p.{h.page}
              </button>
              <button type="button" aria-label="삭제" onClick={() => onDeleteHighlight(h.id)} className="ml-auto rounded p-1 hover:bg-gray-100">
                <Trash2 className="size-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onJumpHighlight(h)}
              className="block w-full rounded px-1.5 py-0.5 text-left text-[13px] leading-5 text-gray-800"
              style={{ background: HIGHLIGHT_COLORS[h.color].fill }}
            >
              {h.text}
            </button>
            <textarea
              defaultValue={h.note}
              onBlur={(e) => e.target.value !== h.note && onUpdateHighlight(h.id, { note: e.target.value })}
              placeholder="메모 추가…"
              rows={h.note ? 2 : 1}
              className="mt-2 w-full resize-none rounded-lg border border-transparent bg-gray-50 px-2 py-1.5 text-[13px] outline-none focus:border-violet-300 focus:bg-white"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Model picker under the chat box (changes the app-wide model, like the header switch). */
function ChatModelPicker() {
  const { settings, update } = useSettings();
  const { state } = useConnectState(false);
  const value = `${settings.provider}:${settings.provider === "claude" ? settings.claudeModel : settings.codexModel}`;
  const groups = (["claude", "codex"] as const).map((p) => ({
    p,
    label: p === "claude" ? "Claude" : "Codex",
    ok: !!state?.[p].loggedIn,
    models: state?.models[p] ?? [],
  }));
  return (
    <label className="flex min-w-0 items-center gap-1 text-xs text-gray-500">
      <Sparkles className="size-3.5 shrink-0" />
      <select
        aria-label="채팅 모델"
        value={value}
        onChange={(e) => {
          const [p, ...rest] = e.target.value.split(":");
          const id = rest.join(":");
          update(p === "claude" ? { provider: "claude", claudeModel: id } : { provider: "codex", codexModel: id });
        }}
        className="max-w-56 min-w-0 truncate rounded-md bg-transparent py-0.5 outline-none hover:bg-gray-100"
      >
        {!state && <option value={value}>{settings.provider === "claude" ? "Claude" : "Codex"} · 기본 모델</option>}
        {groups.map((g) => (
          <optgroup key={g.p} label={g.ok ? g.label : `${g.label} (연동 필요)`}>
            <option value={`${g.p}:`}>{g.label} · 기본(최신) 모델</option>
            {g.models.map((m) => (
              <option key={m.id} value={`${g.p}:${m.id}`}>
                {g.label} · {m.label.replace(/^Claude /, "")}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

// ---------- note tab: a free-form Markdown note per paper ----------

function NoteTab({ paperId, highlights, page }: Props) {
  const [text, setText] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    api
      .getDoc<{ text: string }>(paperId, "note")
      .then((d) => setText(d?.text ?? ""))
      .catch(() => setText(""));
  }, [paperId]);

  const save = (v: string) => {
    setText(v);
    setSaved("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void api
        .putDoc(paperId, "note", { text: v, updatedAt: new Date().toISOString() })
        .then(() => setSaved("saved"))
        .catch(() => setSaved("idle"));
    }, 600);
  };

  const insert = (snippet: string) => {
    const el = area.current;
    const cur = text ?? "";
    const at = el ? el.selectionStart : cur.length;
    const next = cur.slice(0, at) + snippet + cur.slice(at);
    save(next);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.selectionStart = el.selectionEnd = at + snippet.length;
      }
    });
  };

  if (text === null)
    return (
      <p className="flex items-center gap-2 p-5 text-sm text-gray-500">
        <Loader2 className="size-4 animate-spin" /> 불러오는 중…
      </p>
    );
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-gray-100 px-3 py-2 text-xs text-gray-500">
        <button
          type="button"
          onClick={() => setPreview((v) => !v)}
          className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-gray-100"
        >
          {preview ? <PenLine className="size-3.5" /> : <Eye className="size-3.5" />} {preview ? "편집" : "미리보기"}
        </button>
        <button type="button" onClick={() => insert(`\n(p.${page}) `)} className="rounded-md px-2 py-1 hover:bg-gray-100" disabled={preview}>
          현재 쪽 표시
        </button>
        <button
          type="button"
          disabled={preview || highlights.length === 0}
          onClick={() =>
            insert(
              "\n" +
                [...highlights]
                  .sort((a, b) => a.page - b.page)
                  .map((h) => `> ${h.text} (p.${h.page})${h.note ? `\n\n${h.note}` : ""}`)
                  .join("\n\n") +
                "\n",
            )
          }
          className="rounded-md px-2 py-1 hover:bg-gray-100 disabled:opacity-40"
        >
          주석 가져오기
        </button>
        <span className="ml-auto text-gray-400">{saved === "saving" ? "저장 중…" : saved === "saved" ? "저장됨" : ""}</span>
        <button
          type="button"
          title="복사"
          aria-label="노트 복사"
          onClick={() => void navigator.clipboard.writeText(text)}
          className="rounded p-1 hover:bg-gray-100"
        >
          <Copy className="size-3.5" />
        </button>
      </div>
      {preview ? (
        <div className="answer min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm leading-6">
          {text.trim() ? <Markdown>{text}</Markdown> : <p className="text-gray-400">아직 노트가 비어 있어요.</p>}
        </div>
      ) : (
        <textarea
          ref={area}
          value={text}
          onChange={(e) => save(e.target.value)}
          placeholder={"이 논문에 대한 생각을 자유롭게 적어 보세요. Markdown과 $수식$을 쓸 수 있어요.\n\n예) ## 핵심 아이디어\n- …"}
          className="min-h-0 flex-1 resize-none bg-transparent px-5 py-4 font-mono text-[13px] leading-6 outline-none"
          aria-label="논문 노트"
        />
      )}
    </div>
  );
}

// ---------- related papers tab ----------

interface Related {
  recommended: PaperLookup[];
  citing: PaperLookup[];
  source: "semanticscholar" | "arxiv" | null;
}

const asReference = (p: PaperLookup): Reference => ({
  label: "",
  text: p.title ?? "",
  title: p.title,
  year: p.year ? String(p.year) : null,
  firstAuthor: p.authors[0] ?? null,
  arxivId: p.arxivId,
  doi: null,
  url: p.url,
});

function RelatedTab({ paperId, refSummaries, onRefSummary, textReady }: Props) {
  const [data, setData] = useState<Related | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"recommended" | "citing">("recommended");
  const [loading, setLoading] = useState(false);

  const load = (refresh = false) => {
    setLoading(true);
    setError(null);
    fetch(`/api/papers/${paperId}/related${refresh ? "?refresh=1" : ""}`, { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json()) as Related & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setData(body);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };
  // Wait for the text (title, keywords) before the first search.
  const started = useRef(false);
  useEffect(() => {
    if (!textReady || started.current) return;
    started.current = true;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once
  }, [textReady]);

  const list = data ? data[view] : [];
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-gray-100 px-4 py-2 text-xs">
        {(["recommended", "citing"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setView(k)}
            className={cn(
              "rounded-full border px-2.5 py-1",
              view === k ? "border-violet-300 bg-violet-50 font-semibold text-violet-700" : "border-gray-200 text-gray-600 hover:bg-gray-50",
            )}
          >
            {k === "recommended" ? "추천 논문" : "이 논문을 인용한 논문"} {data ? <span className="text-gray-400">{data[k].length}</span> : null}
          </button>
        ))}
        <button
          type="button"
          title="새로 찾기"
          aria-label="관련 논문 새로 찾기"
          disabled={loading}
          onClick={() => load(true)}
          className="ml-auto rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-[#f7f7f9] px-3 py-3">
        {!textReady || (loading && !data) ? (
          <p className="flex items-center gap-2 p-2 text-sm text-gray-500">
            <Loader2 className="size-4 animate-spin" /> 관련 논문을 찾는 중…
          </p>
        ) : error && !data ? (
          <p className="p-2 text-sm text-red-600">{error}</p>
        ) : list.length === 0 ? (
          <p className="p-2 text-sm leading-6 text-gray-500">
            {view === "citing"
              ? data?.source === "arxiv"
                ? "인용 정보는 Semantic Scholar에서 가져와요. 지금은 연결이 원활하지 않아 추천 논문만 arXiv 검색으로 보여드려요. 잠시 후 새로 찾기를 눌러 보세요."
                : "아직 이 논문을 인용한 논문이 없어요."
              : "관련 논문을 찾지 못했어요."}
          </p>
        ) : (
          <>
            {data?.source === "arxiv" && (
              <p className="px-1 text-[11px] leading-4 text-gray-400">Semantic Scholar에 연결하지 못해 arXiv에서 키워드로 찾은 결과예요.</p>
            )}
            {list.map((p, i) => {
              const r = asReference(p);
              return (
                <CitationCard
                  key={`${view}-${p.arxivId ?? p.title}-${i}`}
                  paperId={paperId}
                  reference={r}
                  preset={p}
                  badge={p.year ? String(p.year) : "—"}
                  summary={refSummaries[refKey(r)]}
                  onSummary={onRefSummary}
                  defaultOpen={false}
                />
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- references tab ----------

function ReferencesTab({ paperId, references, refSummaries, onRefSummary, textReady }: Props) {
  const [q, setQ] = useState("");
  if (!textReady || !references) return <NeedsText />;
  if (references.items.length === 0)
    return (
      <p className="p-5 text-sm leading-6 text-gray-500">
        이 논문에서 참고문헌 목록을 찾지 못했어요. (스캔본이거나 &quot;References&quot; 제목이 없는 형식일 수 있어요.)
      </p>
    );
  const needle = q.trim().toLowerCase();
  const list = references.items.filter((r) => !needle || r.text.toLowerCase().includes(needle) || r.label.toLowerCase() === needle);
  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-gray-100 px-4 py-2">
        <div className="flex items-center gap-2 rounded-lg border border-gray-200 px-2.5 py-1.5">
          <Search className="size-3.5 text-gray-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`참고문헌 ${references.items.length}개 검색 (제목·저자·번호)`}
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          />
        </div>
        <p className="mt-1.5 text-[11px] text-gray-400">본문의 인용 번호를 클릭해도 이 정보가 바로 떠요.</p>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {list.map((r, i) => (
          <CitationCard
            key={`${r.label}-${i}`}
            paperId={paperId}
            reference={r}
            summary={refSummaries[refKey(r)]}
            onSummary={onRefSummary}
            defaultOpen={false}
          />
        ))}
      </div>
    </div>
  );
}

function ChatTab({ textReady, page, chatSeed, onChatSeedUsed, chatState: chat, onJump }: Props) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const { messages, input, setInput, busy, send, stop, clear } = chat;

  useEffect(() => {
    if (chatSeed) {
      setInput(`"${chatSeed}"\n\n`);
      onChatSeedUsed();
    }
  }, [chatSeed, onChatSeedUsed, setInput]);

  useEffect(() => {
    void endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  if (!textReady) return <NeedsText />;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-2 py-4 text-sm text-gray-500">
            <p>논문 내용에 대해 무엇이든 물어보세요. 답변은 페이지 번호와 함께 논문을 근거로 합니다.</p>
            {["이 논문의 핵심 기여를 3줄로", "실험 설정과 데이터셋은?", "이 방법의 한계는?"].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setInput(q)}
                className="mr-2 rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="ml-8 rounded-2xl rounded-tr-sm bg-violet-600 px-3.5 py-2 text-sm whitespace-pre-wrap text-white">
              {m.content}
            </div>
          ) : (
            <div key={i} className="mr-2">
              {m.content ? (
                <Markdown className={busy && i === messages.length - 1 ? "reader-caret" : undefined} onPage={onJump}>
                  {m.content}
                </Markdown>
              ) : (
                <Loader2 className="size-4 animate-spin text-gray-400" />
              )}
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>
      <div className="shrink-0 border-t border-gray-100 p-3">
        <div className="flex items-end gap-2 rounded-xl border border-gray-200 px-3 py-2 focus-within:border-violet-400">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input, page);
              }
            }}
            rows={Math.min(6, Math.max(1, input.split("\n").length))}
            placeholder="논문에 대해 질문하기 (Enter 전송, Shift+Enter 줄바꿈)"
            className="max-h-40 flex-1 resize-none bg-transparent text-sm outline-none"
          />
          {busy ? (
            <button type="button" aria-label="중지" onClick={stop} className="rounded-lg bg-gray-200 p-1.5">
              <Square className="size-4" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="전송"
              onClick={() => void send(input, page)}
              disabled={!input.trim()}
              className="rounded-lg bg-violet-600 p-1.5 text-white disabled:opacity-40"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <ChatModelPicker />
          {messages.length > 0 && !busy && (
            <button type="button" onClick={clear} className="ml-auto text-xs text-gray-400 hover:text-gray-600">
              대화 지우기
            </button>
          )}
        </div>
      </div>
    </div>
  );
}


const KIND_LABEL = { explain: "설명", translate: "번역", figure: "그림·수식" } as const;

function HistoryTab({ history, onDeleteHistory, onJump }: Props) {
  if (history.length === 0)
    return (
      <p className="p-5 text-sm leading-6 text-gray-500">
        아직 기록이 없어요. 본문에서 문장을 드래그해 <b>설명</b>·<b>번역</b>을 누르거나, 상단의 <b>그림 설명</b>으로 그림·수식 영역을
        선택해 보세요.
      </p>
    );
  return (
    <div className="h-full space-y-3 overflow-y-auto px-4 py-4">
      {history.map((h) => (
        <div key={h.id} className="rounded-xl border border-gray-200 p-3">
          <div className="mb-2 flex items-center gap-2 text-xs text-gray-500">
            <span className="rounded bg-violet-50 px-1.5 py-0.5 font-medium text-violet-700">{KIND_LABEL[h.kind]}</span>
            <button type="button" onClick={() => onJump(h.page)} className="hover:text-violet-700 hover:underline">
              p.{h.page}
            </button>
            <span>{new Date(h.createdAt).toLocaleString()}</span>
            <span className="uppercase">{h.provider}</span>
            <button type="button" aria-label="삭제" onClick={() => onDeleteHistory(h.id)} className="ml-auto rounded p-1 hover:bg-gray-100">
              <Trash2 className="size-3.5" />
            </button>
          </div>
          {h.quote && <p className="mb-2 line-clamp-3 border-l-2 border-violet-300 pl-2 text-xs leading-5 text-gray-500">{h.quote}</p>}
          <Markdown>{h.answer}</Markdown>
        </div>
      ))}
    </div>
  );
}
