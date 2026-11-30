"use client";

import {
  ArrowUp,
  BookMarked,
  ChevronDown,
  ChevronsUpDown,
  Copy,
  Highlighter,
  History,
  Languages,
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
import type { ChatMessage, ExplanationEntry, Highlight, Keyword, ReferenceList } from "@/lib/reader/types";
import { CitationCard, refKey } from "./CitationCard";
import { api, streamAi } from "./client-api";
import { HIGHLIGHT_COLORS } from "./highlights";
import { Markdown } from "./Markdown";
import { engineFor, useSettings } from "./settings";

export type PanelTab = "summary" | "chat" | "translate" | "notes" | "references" | "history";

export const PANEL_TABS: { id: PanelTab; label: string; icon: typeof Sparkles }[] = [
  { id: "summary", label: "요약", icon: Sparkles },
  { id: "chat", label: "채팅", icon: MessageSquare },
  { id: "translate", label: "페이지 번역", icon: Languages },
  { id: "notes", label: "주석", icon: Highlighter },
  { id: "references", label: "참고문헌", icon: BookMarked },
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
  pendingTranslate: number | null; // page the toolbar asked to translate
  onTranslateHandled: () => void;
  highlights: Highlight[];
  onUpdateHighlight: (id: string, patch: Partial<Highlight>) => void;
  onDeleteHighlight: (id: string) => void;
  onJumpHighlight: (h: Highlight) => void;
  references: ReferenceList | null;
  refSummaries: Record<string, string>;
  onRefSummary: (key: string, text: string) => void;
  position: "right" | "bottom";
  onTogglePosition: () => void;
}

export function SidePanel(props: Props) {
  const { tab, onTab, position, onTogglePosition } = props;
  const bottom = position === "bottom";
  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col bg-white",
        bottom ? "h-[44vh] w-full border-t border-gray-200" : "h-full w-[420px] border-l border-gray-200 max-lg:w-[360px]",
      )}
    >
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
        {tab === "translate" && <TranslateTab {...props} />}
        {tab === "notes" && <NotesTab {...props} />}
        {tab === "references" && <ReferencesTab {...props} />}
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

type SectionId = "keywords" | "tldr" | "summary";

function parseKeywords(text: string): Keyword[] | null {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const arr = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((k): k is Keyword => typeof k === "object" && k !== null && typeof (k as Keyword).term === "string")
      .map((k) => ({ term: k.term.trim(), definition: String(k.definition ?? "").trim() }))
      .filter((k) => k.term);
  } catch {
    return null;
  }
}

function SummaryTab({ paperId, textReady }: Props) {
  const { settings } = useSettings();
  const [keywords, setKeywords] = useState<Keyword[] | null>(null);
  const [tldr, setTldr] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<Record<SectionId, boolean>>({ keywords: false, tldr: false, summary: false });
  const [errors, setErrors] = useState<Partial<Record<SectionId, string>>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const aborts = useRef<Partial<Record<SectionId, AbortController>>>({});

  useEffect(() => {
    Promise.all([
      api.getDoc<Keyword[]>(paperId, "keywords").then((k) => setKeywords(Array.isArray(k) ? k : null)),
      api.getDoc<{ text: string }>(paperId, "tldr").then((t) => setTldr(t?.text ?? null)),
      api.getData.summary(paperId).then((r) => setSummary(r.summary)),
    ])
      .catch(() => undefined)
      .finally(() => setLoaded(true));
    const current = aborts.current;
    return () => Object.values(current).forEach((a) => a?.abort());
  }, [paperId]);

  const run = async (section: SectionId) => {
    aborts.current[section]?.abort();
    const ac = new AbortController();
    aborts.current[section] = ac;
    setBusy((b) => ({ ...b, [section]: true }));
    setErrors((e) => ({ ...e, [section]: undefined }));
    if (section === "tldr") setTldr("");
    if (section === "summary") setSummary("");
    try {
      const full = await streamAi(
        { ...engineFor(settings), task: section, paperId, lang: settings.lang },
        (t) => {
          if (section === "tldr") setTldr(t);
          if (section === "summary") setSummary(t);
        },
        ac.signal,
      );
      if (full.includes("[오류]")) throw new Error(full.replace(/[\s\S]*\[오류\]/, "").trim());
      if (section === "keywords") {
        const k = parseKeywords(full);
        if (!k?.length) throw new Error("키워드를 정리하지 못했어요. 다시 생성해 주세요.");
        setKeywords(k);
        await api.putDoc(paperId, "keywords", k);
      } else if (section === "tldr") await api.putDoc(paperId, "tldr", { text: full.trim() });
      else await api.putData(paperId, "summary", { summary: full });
    } catch (e) {
      if (!ac.signal.aborted) setErrors((er) => ({ ...er, [section]: (e as Error).message }));
    } finally {
      setBusy((b) => ({ ...b, [section]: false }));
    }
  };

  if (!textReady) return <NeedsText />;
  if (!loaded) return null;
  const nothing = !keywords?.length && !tldr && !summary && !Object.values(busy).some(Boolean);
  if (nothing)
    return (
      <div className="flex flex-col items-start gap-3 px-5 py-8">
        <p className="text-sm leading-6 text-gray-600">
          논문 전체를 읽고 <b>키워드 사전</b>, <b>3줄 요약</b>, <b>상세 요약</b>(문제·방법·결과·한계)을 만들어요. 결과는 로컬에 저장돼요.
        </p>
        <button
          type="button"
          onClick={() => (["keywords", "tldr", "summary"] as const).forEach((s) => void run(s))}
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
        onStop={() => aborts.current.keywords?.abort()}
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
        onStop={() => aborts.current.tldr?.abort()}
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
        onStop={() => aborts.current.summary?.abort()}
        empty={!summary}
      >
        <Markdown className={cn(busy.summary && "reader-caret")}>{summary ?? ""}</Markdown>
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
                    void navigator.clipboard.writeText(copyText).then(() => {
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

function NotesTab({ highlights, onUpdateHighlight, onDeleteHighlight, onJumpHighlight }: Props) {
  const [copied, setCopied] = useState(false);
  const list = [...highlights].sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));
  if (list.length === 0)
    return (
      <p className="p-5 text-sm leading-6 text-gray-500">
        아직 주석이 없어요. 본문을 드래그한 뒤 색을 눌러 <b>하이라이트</b>하거나 <b>메모</b>를 남겨 보세요.
      </p>
    );
  const markdown = list
    .map((h) => `- (p.${h.page}) ${h.text}${h.note ? `\n  - 메모: ${h.note.replace(/\n/g, " ")}` : ""}`)
    .join("\n");
  return (
    <div className="flex h-full flex-col">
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

function ChatTab({ paperId, textReady, page, chatSeed, onChatSeedUsed }: Props) {
  const { settings } = useSettings();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api.getData.chat(paperId).then(setMessages).catch(() => undefined);
    return () => abortRef.current?.abort();
  }, [paperId]);

  useEffect(() => {
    if (chatSeed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- seeded from a selection in the viewer
      setInput(`"${chatSeed}"\n\n`);
      onChatSeedUsed();
    }
  }, [chatSeed, onChatSeedUsed]);

  useEffect(() => {
    void endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const send = async () => {
    const q = input.trim();
    if (!q || busy) return;
    const now = new Date().toISOString();
    const base: ChatMessage[] = [...messages, { role: "user", content: q, createdAt: now }];
    setMessages([...base, { role: "assistant", content: "", createdAt: now }]);
    setInput("");
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    let answer = "";
    try {
      answer = await streamAi(
        {
          ...engineFor(settings),
          task: "chat",
          paperId,
          page,
          question: q,
          history: messages.map(({ role, content }) => ({ role, content })),
          lang: settings.lang,
        },
        (t) => {
          answer = t;
          setMessages([...base, { role: "assistant", content: t, createdAt: now }]);
        },
        ac.signal,
      );
    } catch (e) {
      if (!ac.signal.aborted) answer = `[오류] ${(e as Error).message}`;
    } finally {
      setBusy(false);
      const final: ChatMessage[] = [...base, { role: "assistant", content: answer || "(중지됨)", createdAt: now }];
      setMessages(final);
      void api.putData(paperId, "chat", final).catch(() => undefined);
    }
  };

  if (!textReady) return <NeedsText />;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-2 py-4 text-sm text-gray-500">
            <p>논문 내용에 대해 무엇이든 물어보세요. 답변은 페이지 번호와 함께 논문을 근거로 합니다.</p>
            {["이 논문의 핵심 기여를 3줄로", "실험 설정과 데이터셋은?", "이 방법의 한계는?"].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setInput(s)}
                className="mr-2 rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50"
              >
                {s}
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
                <Markdown className={busy && i === messages.length - 1 ? "reader-caret" : undefined}>{m.content}</Markdown>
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
                void send();
              }
            }}
            rows={Math.min(6, Math.max(1, input.split("\n").length))}
            placeholder="논문에 대해 질문하기 (Enter 전송, Shift+Enter 줄바꿈)"
            className="max-h-40 flex-1 resize-none bg-transparent text-sm outline-none"
          />
          {busy ? (
            <button type="button" aria-label="중지" onClick={() => abortRef.current?.abort()} className="rounded-lg bg-gray-200 p-1.5">
              <Square className="size-4" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="전송"
              onClick={() => void send()}
              disabled={!input.trim()}
              className="rounded-lg bg-violet-600 p-1.5 text-white disabled:opacity-40"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </div>
        {messages.length > 0 && !busy && (
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              void api.putData(paperId, "chat", []);
            }}
            className="mt-2 text-xs text-gray-400 hover:text-gray-600"
          >
            대화 지우기
          </button>
        )}
      </div>
    </div>
  );
}

function TranslateTab({ paperId, textReady, page, numPages, onJump, pendingTranslate, onTranslateHandled }: Props) {
  const { settings } = useSettings();
  const [all, setAll] = useState<Record<string, string>>({});
  const [busyPage, setBusyPage] = useState<number | null>(null);
  const [live, setLive] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const allRef = useRef<Record<string, string>>({});

  useEffect(() => {
    api.getData
      .translations(paperId)
      .then((t) => {
        allRef.current = t;
        setAll(t);
      })
      .catch(() => undefined);
    return () => abortRef.current?.abort();
  }, [paperId]);

  const translate = async (p: number) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusyPage(p);
    setLive("");
    setError(null);
    try {
      const full = await streamAi(
        { ...engineFor(settings), task: "translate-page", paperId, page: p, lang: settings.lang },
        setLive,
        ac.signal,
      );
      if (!full.includes("[오류]")) {
        const next = { ...allRef.current, [p]: full };
        allRef.current = next;
        setAll(next);
        void api.putData(paperId, "translations", next).catch(() => undefined);
      } else setError(full.replace("[오류]", "").trim());
    } catch (e) {
      if (!ac.signal.aborted) setError((e as Error).message);
    } finally {
      if (abortRef.current === ac) setBusyPage(null);
    }
  };

  useEffect(() => {
    if (pendingTranslate === null || !textReady) return;
    const target = pendingTranslate;
    const t = setTimeout(() => {
      onTranslateHandled();
      if (!allRef.current[target]) void translate(target);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to explicit requests
  }, [pendingTranslate, textReady]);

  if (!textReady) return <NeedsText />;
  const text = busyPage === page ? live : all[page];
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-gray-100 px-4 py-2 text-sm">
        <span className="font-semibold">
          {page} / {numPages} 페이지
        </span>
        <div className="ml-auto flex gap-1">
          <button type="button" disabled={page <= 1} onClick={() => onJump(page - 1)} className="rounded-md px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-40">
            이전
          </button>
          <button type="button" disabled={page >= numPages} onClick={() => onJump(page + 1)} className="rounded-md px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-40">
            다음
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {text ? (
          <Markdown className={busyPage === page ? "reader-caret" : undefined}>{text}</Markdown>
        ) : busyPage === page ? (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="size-4 animate-spin" /> {page}페이지 번역 중…
          </p>
        ) : (
          <div className="flex flex-col items-start gap-3 py-6">
            <p className="text-sm text-gray-600">지금 보고 있는 페이지를 {settings.lang}(으)로 번역합니다. 번역은 저장돼서 다시 열어도 남아 있어요.</p>
            <button
              type="button"
              onClick={() => void translate(page)}
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
            >
              <Languages className="size-4" /> {page}페이지 번역
            </button>
          </div>
        )}
        {busyPage !== null && busyPage !== page && (
          <p className="mt-3 text-xs text-gray-400">{busyPage}페이지 번역 진행 중…</p>
        )}
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
      {all[page] && busyPage !== page && (
        <div className="flex shrink-0 justify-end border-t border-gray-100 px-4 py-2">
          <button type="button" onClick={() => void translate(page)} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800">
            <RefreshCw className="size-3" /> 다시 번역
          </button>
        </div>
      )}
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
