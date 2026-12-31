"use client";

import { Check, Copy, ExternalLink, Loader2, Plug, RefreshCw, Unplug, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { ConnectState, Effort, Provider } from "@/lib/reader/types";
import { api } from "./client-api";
import { themeProps, useSettings } from "./settings";

const NAMES: Record<Provider, { title: string; sub: string; install: string }> = {
  claude: { title: "Claude Code", sub: "Claude 구독(Pro·Max) 계정으로 사용", install: "npm install -g @anthropic-ai/claude-code" },
  codex: { title: "Codex", sub: "ChatGPT(Plus·Pro) 계정으로 사용", install: "npm install -g @openai/codex" },
};

const EFFORT_LABEL: Record<Effort, string> = {
  low: "낮음 · 빠름",
  medium: "보통",
  high: "높음",
  xhigh: "매우 높음",
  max: "최대 · 느림",
};

/** Shared connection state; polls while a sign-in is running. */
export function useConnectState(open: boolean) {
  const [state, setState] = useState<ConnectState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback((fresh = false) => {
    api
      .connect(fresh)
      .then((s) => {
        setState(s);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const running = !!(state?.sessions.claude?.running || state?.sessions.codex?.running);
  useEffect(() => {
    if (!open && !running) return;
    const t = setInterval(() => refresh(running), running ? 1500 : 15000);
    return () => clearInterval(t);
  }, [open, running, refresh]);

  const act = useCallback(async (p: Provider, action: "login" | "login-device" | "code" | "cancel" | "logout", code?: string) => {
    try {
      setState(await api.connectAction(p, action, code));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  return { state, error, refresh, act };
}

export function statusTone(state: ConnectState | null, p: Provider): "ok" | "login" | "missing" | "unknown" {
  if (!state) return "unknown";
  const s = state[p];
  if (!s.installed) return "missing";
  return s.loggedIn ? "ok" : "login";
}

export function ConnectPanel({ onClose, conn }: { onClose: () => void; conn: ReturnType<typeof useConnectState> }) {
  const { settings, update } = useSettings();
  const { state, error, refresh, act } = conn;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-16" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="AI 연동"
        {...themeProps(settings)}
        className="reader-root w-full max-w-2xl rounded-2xl bg-white shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-gray-100 px-5 py-4">
          <Plug className="size-5 text-violet-600" />
          <h2 className="text-base font-semibold">AI 연동</h2>
          <button
            type="button"
            onClick={() => refresh(true)}
            className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-gray-500 hover:bg-gray-100"
          >
            <RefreshCw className="size-3.5" /> 상태 새로고침
          </button>
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100">
            <X className="size-4" />
          </button>
        </div>
        <p className="px-5 pt-4 text-[13px] leading-6 text-gray-600">
          이 컴퓨터의 Claude Code·Codex 앱을 내 계정에 연동하면 API 키 없이 구독 플랜 사용량으로 AI 기능을 씁니다. 연동하기를 누르면
          브라우저에 로그인 창이 열리고, 로그인을 마치면 자동으로 연결돼요.
        </p>
        {error && <p className="mx-5 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="grid gap-4 p-5 md:grid-cols-2">
          {(["claude", "codex"] as const).map((p) => (
            <ProviderCard
              key={p}
              p={p}
              state={state}
              selected={settings.provider === p}
              onSelect={() => update({ provider: p })}
              act={act}
            />
          ))}
        </div>
        {state && (
          <div className="grid gap-4 border-t border-gray-100 p-5 md:grid-cols-2">
            {(["claude", "codex"] as const).map((p) => {
              const models = state.models[p];
              const modelKey = p === "claude" ? "claudeModel" : "codexModel";
              const effortKey = p === "claude" ? "claudeEffort" : "codexEffort";
              const current = settings[modelKey];
              const effective = models.find((m) => m.id === current) ?? models[0];
              const efforts = effective?.efforts ?? [];
              return (
                <div key={p}>
                  <h3 className="mb-2 text-sm font-semibold">{NAMES[p].title} 모델</h3>
                  {models.length === 0 ? (
                    <p className="text-xs text-gray-500">{p === "codex" ? "Codex를 설치하면 모델 목록이 표시돼요." : "모델 목록 없음"}</p>
                  ) : (
                    <div className="space-y-1.5">
                      <ModelRadio
                        checked={current === ""}
                        onChange={() => update({ [modelKey]: "" })}
                        title={`자동 · 최신 (${models[0].label})`}
                        desc="새 모델이 나오면 자동으로 최신을 사용"
                      />
                      {models.map((m) => (
                        <ModelRadio
                          key={m.id}
                          checked={current === m.id}
                          onChange={() => update({ [modelKey]: m.id })}
                          title={m.label}
                          desc={m.description}
                        />
                      ))}
                      <p className="pt-1 text-xs text-gray-400">
                        설치된 {NAMES[p].title}가 알려주는 목록이에요. 새 모델이 안 보이면 터미널에서{" "}
                        <code>{p === "claude" ? "claude update" : `${NAMES[p].install}@latest`}</code>를 실행해 주세요.
                      </p>
                    </div>
                  )}
                  {efforts.length > 0 && (
                    <label className="mt-3 block">
                      <span className="text-xs font-medium text-gray-700">추론 강도</span>
                      <select
                        value={settings[effortKey]}
                        onChange={(e) => update({ [effortKey]: e.target.value as Effort | "" })}
                        className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-sm outline-none"
                      >
                        <option value="">기본값{effective?.defaultEffort ? ` (${EFFORT_LABEL[effective.defaultEffort]})` : ""}</option>
                        {efforts.map((e) => (
                          <option key={e} value={e}>
                            {EFFORT_LABEL[e]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="flex items-center gap-3 border-t border-gray-100 px-5 py-4">
          <label className="text-sm text-gray-700">
            답변 언어{" "}
            <select
              value={settings.lang}
              onChange={(e) => update({ lang: e.target.value })}
              className="ml-2 rounded-lg border border-gray-200 px-2 py-1 text-sm outline-none"
            >
              {["한국어", "English", "日本語", "简体中文"].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={onClose} className="ml-auto rounded-lg bg-[#2e2e2e] px-4 py-2 text-sm font-semibold text-white">
            완료
          </button>
        </div>
      </div>
    </div>
  );
}

function ModelRadio({ checked, onChange, title, desc }: { checked: boolean; onChange: () => void; title: string; desc: string }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2",
        checked ? "border-violet-400 bg-violet-50" : "border-gray-200 hover:bg-gray-50",
      )}
    >
      <input type="radio" checked={checked} onChange={onChange} className="mt-1 accent-violet-600" />
      <span>
        <span className="block text-[13px] font-medium">{title}</span>
        {desc && <span className="block text-xs leading-5 text-gray-500">{desc}</span>}
      </span>
    </label>
  );
}

function ProviderCard({
  p,
  state,
  selected,
  onSelect,
  act,
}: {
  p: Provider;
  state: ConnectState | null;
  selected: boolean;
  onSelect: () => void;
  act: ReturnType<typeof useConnectState>["act"];
}) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const st = state?.[p];
  const session = state?.sessions[p];
  const tone = statusTone(state, p);
  const install = `${NAMES[p].install}${st?.problem ? "@latest" : ""}`;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };

  return (
    <div className={cn("flex flex-col rounded-xl border p-4", selected ? "border-violet-400 ring-2 ring-violet-100" : "border-gray-200")}>
      <div className="flex items-start gap-2">
        <div>
          <h3 className="text-[15px] font-semibold">{NAMES[p].title}</h3>
          <p className="text-xs text-gray-500">{NAMES[p].sub}</p>
        </div>
        <span
          className={cn(
            "ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
            tone === "ok" && "bg-emerald-50 text-emerald-700",
            tone === "login" && "bg-amber-50 text-amber-700",
            tone === "missing" && "bg-red-50 text-red-600",
            tone === "unknown" && "bg-gray-100 text-gray-500",
          )}
        >
          {tone === "ok" ? "연동됨" : tone === "login" ? "연동 필요" : tone === "missing" ? (st?.problem ? "실행 안 됨" : "미설치") : "확인 중"}
        </span>
      </div>

      <div className="mt-3 flex-1 text-xs leading-5 text-gray-600">
        {!state ? (
          <Loader2 className="size-4 animate-spin text-gray-400" />
        ) : !st?.installed ? (
          <div className="space-y-2">
            {st?.problem ? (
              <>
                <p>{NAMES[p].title}가 설치되어 있는데 실행이 안 돼요. 다시 설치한 뒤 상태 새로고침을 눌러 주세요.</p>
                <p className="rounded-lg bg-red-50 px-2.5 py-1.5 font-mono text-[11px] break-all text-red-700">{st.problem}</p>
              </>
            ) : (
              <p>이 컴퓨터에서 {NAMES[p].title}를 찾지 못했어요. 터미널에서 설치한 뒤 상태 새로고침을 눌러 주세요.</p>
            )}
            <div className="flex items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 font-mono text-[11px] text-gray-100">
              <span className="min-w-0 flex-1 truncate">{install}</span>
              <button
                type="button"
                aria-label="설치 명령 복사"
                onClick={() =>
                  void navigator.clipboard.writeText(install).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1200);
                  })
                }
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </button>
            </div>
          </div>
        ) : session?.running ? (
          <div className="space-y-2">
            <p className="flex items-center gap-2 font-medium text-gray-800">
              <Loader2 className="size-3.5 animate-spin" /> 브라우저에서 로그인을 마쳐 주세요
            </p>
            {session.deviceCode && (
              <p>
                로그인 페이지에 이 코드를 입력하세요:{" "}
                <span className="rounded bg-violet-50 px-2 py-0.5 font-mono text-sm font-semibold text-violet-700">{session.deviceCode}</span>
              </p>
            )}
            {session.urls.slice(0, 1).map((u) => (
              <a
                key={u}
                href={u}
                target="_blank"
                rel="noreferrer"
                className="flex w-fit items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-800 hover:bg-gray-50"
              >
                <ExternalLink className="size-3.5" /> 로그인 페이지 열기
              </a>
            ))}
            {p === "claude" && (
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.trim()) void run(() => act(p, "code", code)).then(() => setCode(""));
                }}
              >
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="로그인 후 코드가 보이면 여기에 붙여넣기"
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1.5 outline-none focus:border-violet-400"
                />
                <button type="submit" className="rounded-lg bg-violet-600 px-2.5 text-white">
                  입력
                </button>
              </form>
            )}
            <button type="button" onClick={() => void run(() => act(p, "cancel"))} className="text-gray-400 hover:text-gray-700">
              취소
            </button>
          </div>
        ) : st.loggedIn ? (
          <p>
            {st.detail ?? "계정"}으로 연동되어 있어요 · <span className="text-gray-400">{st.version}</span>
          </p>
        ) : (
          <div className="space-y-1">
            <p>설치됨 · {st.version}</p>
            {session && session.exitCode !== 0 && session.exitCode !== null && (
              <p className="whitespace-pre-wrap text-red-600">연동이 완료되지 않았어요. {session.output.trim().split("\n").slice(-2).join(" ")}</p>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {st?.installed && !session?.running && !st.loggedIn && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => act(p, "login"))}
              className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              <Plug className="size-3.5" /> 연동하기
            </button>
            {p === "codex" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => act(p, "login-device"))}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
              >
                코드로 연동
              </button>
            )}
          </>
        )}
        {st?.loggedIn && !session?.running && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirm(`${NAMES[p].title} 연동을 해제할까요? 이 컴퓨터의 ${NAMES[p].title} 로그인도 함께 해제돼요.`)) void run(() => act(p, "logout"));
            }}
            className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50"
          >
            <Unplug className="size-3.5" /> 연동 해제
          </button>
        )}
        <button
          type="button"
          onClick={onSelect}
          className={cn(
            "ml-auto rounded-lg px-3 py-1.5 text-xs font-semibold",
            selected ? "bg-violet-50 text-violet-700" : "text-gray-600 hover:bg-gray-100",
          )}
        >
          {selected ? "✓ 사용 중" : "이 엔진 사용"}
        </button>
      </div>
    </div>
  );
}
