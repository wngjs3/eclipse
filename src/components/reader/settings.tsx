"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Effort, Provider } from "@/lib/reader/types";

export interface ReaderSettings {
  provider: Provider;
  claudeModel: string; // "" = newest (server picks Opus 5.5)
  codexModel: string; // "" = newest in Codex's own catalog
  claudeEffort: Effort | "";
  codexEffort: Effort | "";
  lang: string;
  panelPosition: "right" | "bottom";
}

const DEFAULTS: ReaderSettings = {
  provider: "claude",
  claudeModel: "",
  codexModel: "",
  claudeEffort: "",
  codexEffort: "",
  lang: "한국어",
  panelPosition: "right",
};
const KEY = "eclipse-settings";

const Ctx = createContext<{ settings: ReaderSettings; update: (p: Partial<ReaderSettings>) => void } | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULTS);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from storage after mount
      if (raw) setSettings({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<ReaderSettings>) });
    } catch {
      /* storage unavailable */
    }
  }, []);
  const update = useCallback((p: Partial<ReaderSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...p };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }, []);
  return <Ctx.Provider value={{ settings, update }}>{children}</Ctx.Provider>;
}

export function useSettings() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSettings outside SettingsProvider");
  return v;
}

/** Provider, model and effort to send with an AI request. Empty values mean "newest / CLI default". */
export function engineFor(s: ReaderSettings): { provider: Provider; model?: string; effort?: Effort } {
  const model = (s.provider === "claude" ? s.claudeModel : s.codexModel).trim() || undefined;
  const effort = (s.provider === "claude" ? s.claudeEffort : s.codexEffort) || undefined;
  return { provider: s.provider, model, effort };
}
