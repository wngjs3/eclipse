"use client";

import { ArrowUp, History, Languages, Loader2, MessageSquare, RefreshCw, Sparkles, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { ChatMessage, ExplanationEntry } from "@/lib/reader/types";
import { api, streamAi } from "./client-api";
import { Markdown } from "./Markdown";
import { engineFor, useSettings } from "./settings";

export type PanelTab = "summary" | "chat" | "translate" | "history";

export const PANEL_TABS: { id: PanelTab; label: string; icon: typeof Sparkles }[] = [
  { id: "summary", label: "요약", icon: Sparkles },
  { id: "chat", label: "채팅", icon: MessageSquare },
  { id: "translate", label: "페이지 번역", icon: Languages },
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
}

export function SidePanel(props: Props) {
  const { tab, onTab } = props;
  return (
    <aside className="flex h-full w-[420px] shrink-0 flex-col border-l border-gray-200 bg-white max-lg:w-[360px]">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-gray-100 px-2">
        {PANEL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTab(t.id)}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors",
              tab === t.id ? "bg-violet-50 font-semibold text-violet-700" : "text-gray-600 hover:bg-gray-100",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === "summary" && <SummaryTab {...props} />}
        {tab === "chat" && <ChatTab {...props} />}
        {tab === "translate" && <TranslateTab {...props} />}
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

function SummaryTab({ paperId, textReady }: Props) {
  const { settings } = useSettings();
  const [summary, setSummary] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api.getData
      .summary(paperId)
      .then((r) => setSummary(r.summary))
      .catch(() => undefined)
      .finally(() => setLoaded(true));
    return () => abortRef.current?.abort();
  }, [paperId]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setSummary("");
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const full = await streamAi(
        { ...engineFor(settings), task: "summary", paperId, lang: settings.lang },
        setSummary,
        ac.signal,
      );
      if (!full.includes("[오류]")) await api.putData(paperId, "summary", { summary: full });
    } catch (e) {
      if (!ac.signal.aborted) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!textReady) return <NeedsText />;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {!loaded ? null : summary ? (
          <Markdown className={busy ? "reader-caret" : undefined}>{summary}</Markdown>
        ) : busy ? (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="size-4 animate-spin" /> 논문 전체를 읽고 요약하는 중… (긴 논문은 1–2분 걸릴 수 있어요)
          </p>
        ) : (
          <div className="flex flex-col items-start gap-3 py-6">
            <p className="text-sm text-gray-600">논문 전체를 읽고 문제·방법·결과·한계를 정리합니다. 결과는 로컬에 저장돼요.</p>
            <button
              type="button"
              onClick={run}
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
            >
              <Sparkles className="size-4" /> 요약 생성
            </button>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
      {summary && (
        <div className="flex shrink-0 justify-end gap-2 border-t border-gray-100 px-4 py-2">
          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="flex items-center gap-1 text-xs text-gray-500">
              <Square className="size-3" /> 중지
            </button>
          ) : (
            <button type="button" onClick={run} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800">
              <RefreshCw className="size-3" /> 다시 생성
            </button>
          )}
        </div>
      )}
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
