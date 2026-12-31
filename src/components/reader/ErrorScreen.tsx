"use client";

import { Bug, Loader2, RotateCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { BugReportDialog } from "./BugReportDialog";
import { installErrorLog } from "./errorLog";
import { SettingsProvider, useSettings } from "./settings";
import "./reader.css";

const RELOADED_KEY = "eclipse-auto-reload";

/** After an update, a tab opened before it asks for files of the previous version, which are gone. */
const isOldTab = (error: unknown) =>
  error instanceof Error && (error.name === "ChunkLoadError" || /load(ing)? (css )?chunk|dynamically imported module/i.test(error.message));

function reloadedJustNow(): boolean {
  try {
    return Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < 60_000;
  } catch {
    return true; // can't remember it: don't risk a reload loop
  }
}

/** Shown in place of a page that crashed. A tab left over from before an update reloads by itself. */
export function ErrorScreen({ error }: { error: unknown }) {
  return (
    <SettingsProvider>
      <Screen error={error} />
    </SettingsProvider>
  );
}

function Screen({ error }: { error: unknown }) {
  const { settings } = useSettings();
  const [updating, setUpdating] = useState(() => isOldTab(error) && !reloadedJustNow());
  const [slow, setSlow] = useState(false);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    installErrorLog();
    console.error(error);
  }, [error]);

  // Reload as soon as the server runs the version that is on disk.
  useEffect(() => {
    if (!updating) return;
    let alive = true;
    const started = Date.now();
    const check = async () => {
      const state = await fetch("/api/version?local=1", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ stale?: boolean }>) : null))
        .catch(() => null); // restarting
      if (!alive) return;
      if (state && !state.stale) {
        try {
          sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
          window.location.reload();
        } catch {
          setUpdating(false);
        }
      } else if (Date.now() - started > 20_000) setSlow(true);
    };
    void check();
    const t = setInterval(() => void check(), 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [updating]);

  const message = error instanceof Error ? error.message : String(error);
  return (
    <div data-theme={settings.theme} className="flex min-h-dvh flex-1 items-center justify-center bg-white p-6 text-gray-900">
      {updating ? (
        <div className="max-w-md text-center">
          <Loader2 className="mx-auto size-7 animate-spin text-violet-600" />
          <h1 className="mt-4 text-lg font-bold">새 버전으로 바꾸는 중이에요</h1>
          <p className="mt-2 text-sm leading-6 text-gray-500">준비되면 이 화면이 저절로 새로고침돼요. 논문과 기록은 그대로예요.</p>
          {slow && (
            <p className="mt-3 text-sm leading-6 text-gray-500">
              오래 걸리면 터미널에서 <code className="rounded bg-gray-100 px-1.5 py-0.5">eclipse update</code>를 실행해 주세요.
            </p>
          )}
        </div>
      ) : (
        <div className="w-full max-w-md">
          <TriangleAlert className="size-7 text-amber-600" />
          <h1 className="mt-4 text-lg font-bold">화면을 그리다가 문제가 생겼어요</h1>
          <p className="mt-2 text-sm leading-6 text-gray-500">논문과 기록은 컴퓨터에 그대로 있어요. 새로고침해도 계속되면 버그로 제보해 주세요.</p>
          <pre className="mt-4 max-h-32 overflow-auto rounded-lg bg-gray-50 p-3 text-xs whitespace-pre-wrap text-gray-600">{message.slice(0, 600)}</pre>
          <div className="mt-5 flex flex-wrap items-center gap-2 text-sm font-medium">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-white hover:bg-violet-700"
            >
              <RotateCw className="size-4" /> 새로고침
            </button>
            <button
              type="button"
              onClick={() => {
                // A full page load on purpose: nothing of the crashed page should stay.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                window.location.assign("/");
              }}
              className="rounded-lg border border-gray-200 px-4 py-2 hover:bg-gray-50"
            >
              라이브러리로
            </button>
            <button
              type="button"
              onClick={() => setReporting(true)}
              className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2 hover:bg-gray-50"
            >
              <Bug className="size-4" /> 버그 제보
            </button>
          </div>
        </div>
      )}
      {reporting && <BugReportDialog settings={settings} onClose={() => setReporting(false)} />}
    </div>
  );
}
