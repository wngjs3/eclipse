import "server-only";
import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { ConnectState, Effort, LoginSession, ModelOption, Provider, ProviderStatus } from "./types";
import { EFFORTS } from "./types";

const execFileAsync = promisify(execFile);

const BIN: Record<Provider, string> = {
  claude: process.env.CLAUDE_BIN ?? "claude",
  codex: process.env.CODEX_BIN ?? "codex",
};

/**
 * Latest Claude models, newest first. Claude Code accepts these IDs with `--model`.
 * Fable can be missing on some plans; the runner falls back to Opus 5.5 automatically.
 */
export const CLAUDE_MODELS: ModelOption[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", description: "최신 Opus · 추천 기본값", efforts: EFFORTS, defaultEffort: null },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2", description: "가장 강력한 모델 · 플랜에 없으면 Opus 5.5로 자동 대체", efforts: EFFORTS, defaultEffort: null },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", description: "빠르고 균형 잡힌 모델", efforts: EFFORTS, defaultEffort: null },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", description: "가장 빠르고 가벼운 모델", efforts: EFFORTS, defaultEffort: null },
];

// ---------- status ----------

const STATUS_TTL = 30_000;
const cache = new Map<Provider, { at: number; value: ProviderStatus }>();

async function version(p: Provider): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(BIN[p], ["--version"], { timeout: 15000 });
    return stdout.trim().split("\n")[0] || "";
  } catch {
    return null;
  }
}

async function claudeAuth(): Promise<{ loggedIn: boolean; detail: string | null }> {
  try {
    const { stdout } = await execFileAsync(BIN.claude, ["auth", "status", "--json"], { timeout: 15000 });
    const j = JSON.parse(stdout) as { loggedIn?: boolean; authMethod?: string; apiProvider?: string; email?: string };
    const detail = j.email ?? (j.authMethod?.includes("api") ? "API 키" : j.loggedIn ? "Claude 계정" : null);
    return { loggedIn: !!j.loggedIn, detail };
  } catch (e) {
    // Older CLIs print text or exit non-zero when logged out.
    const out = `${(e as { stdout?: string }).stdout ?? ""}`;
    return { loggedIn: /"loggedIn":\s*true/.test(out), detail: null };
  }
}

async function codexAuth(): Promise<{ loggedIn: boolean; detail: string | null }> {
  try {
    const { stdout, stderr } = await execFileAsync(BIN.codex, ["login", "status"], { timeout: 15000 });
    const text = `${stdout}\n${stderr}`.trim();
    if (/not logged in/i.test(text)) return { loggedIn: false, detail: null };
    return { loggedIn: true, detail: /chatgpt/i.test(text) ? "ChatGPT 계정" : /api key/i.test(text) ? "API 키" : text.split("\n")[0] };
  } catch {
    return { loggedIn: false, detail: null };
  }
}

export async function providerStatus(p: Provider, fresh = false): Promise<ProviderStatus> {
  const hit = cache.get(p);
  if (!fresh && hit && Date.now() - hit.at < STATUS_TTL) return hit.value;
  const v = await version(p);
  let value: ProviderStatus = { installed: v !== null, version: v || null, loggedIn: false, detail: null };
  if (v !== null) value = { ...value, ...(p === "claude" ? await claudeAuth() : await codexAuth()) };
  cache.set(p, { at: Date.now(), value });
  return value;
}

export async function codexLoggedIn(): Promise<boolean> {
  // A cached "logged out" is re-checked so a fresh sign-in works immediately.
  return (await providerStatus("codex")).loggedIn || (await providerStatus("codex", true)).loggedIn;
}

// ---------- model catalog ----------

let codexModelsCache: { at: number; value: ModelOption[] } | null = null;

interface CodexCatalogModel {
  slug: string;
  display_name?: string;
  description?: string;
  visibility?: string;
  priority?: number;
  default_reasoning_level?: string;
  supported_reasoning_levels?: { effort: string }[];
}

/** Codex's own model list (`codex debug models`), newest/recommended first. */
export async function codexModels(): Promise<ModelOption[]> {
  if (codexModelsCache && Date.now() - codexModelsCache.at < 10 * 60_000) return codexModelsCache.value;
  try {
    const { stdout } = await execFileAsync(BIN.codex, ["debug", "models"], { timeout: 30000, maxBuffer: 64 * 1024 * 1024 });
    const models = (JSON.parse(stdout) as { models: CodexCatalogModel[] }).models;
    const isEffort = (x: string): x is Effort => (EFFORTS as string[]).includes(x);
    const value = models
      .filter((m) => m.visibility === "list")
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map<ModelOption>((m) => ({
        id: m.slug,
        label: m.display_name ?? m.slug,
        description: m.description ?? "",
        efforts: (m.supported_reasoning_levels ?? []).map((l) => l.effort).filter(isEffort),
        defaultEffort: m.default_reasoning_level && isEffort(m.default_reasoning_level) ? m.default_reasoning_level : null,
      }));
    codexModelsCache = { at: Date.now(), value };
    return value;
  } catch {
    return [];
  }
}

// ---------- login / logout sessions ----------

interface Session extends LoginSession {
  child: ChildProcessWithoutNullStreams | null;
}

// Kept on globalThis so dev hot-reloads do not orphan a running sign-in.
const g = globalThis as typeof globalThis & { __readerLoginSessions?: Map<Provider, Session> };
const sessions = (g.__readerLoginSessions ??= new Map<Provider, Session>());

const URL_RE = /https?:\/\/[^\s"'<>]+/g;
const CODE_RE = /\b([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/;

function publicSession(s: Session): LoginSession {
  const { child: _child, ...rest } = s;
  void _child;
  return rest;
}

/**
 * Starts the CLI's own sign-in flow (it opens the browser on this computer).
 * The UI shows the sign-in URL and, if the CLI asks for one, a box to paste the code.
 */
export function startLogin(p: Provider, mode: "browser" | "device" = "browser"): LoginSession {
  const existing = sessions.get(p);
  if (existing?.running) return publicSession(existing);

  const args = p === "claude" ? ["auth", "login"] : mode === "device" ? ["login", "--device-auth"] : ["login"];
  const child = spawn(/*turbopackIgnore: true*/ BIN[p], args, { env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  const s: Session = {
    provider: p,
    running: true,
    urls: [],
    deviceCode: null,
    waitingForCode: false,
    output: "",
    exitCode: null,
    startedAt: new Date().toISOString(),
    child,
  };
  sessions.set(p, s);

  const onData = (d: Buffer) => {
    const text = d.toString("utf8").replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
    s.output = (s.output + text).slice(-6000);
    for (const u of text.match(URL_RE) ?? []) {
      const clean = u.replace(/[).,]+$/, "");
      // Skip the CLI's own localhost callback server; keep the real sign-in page.
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(clean)) continue;
      if (!s.urls.includes(clean)) s.urls.push(clean);
    }
    const code = CODE_RE.exec(text);
    if (code && p === "codex") s.deviceCode = code[1];
    if (/paste.*code|enter.*code|authorization code/i.test(text)) s.waitingForCode = true;
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.stdin.on("error", () => undefined);
  child.on("error", (e) => {
    s.output += `\n${e.message}`;
    s.running = false;
    s.exitCode = -1;
    s.child = null;
  });
  child.on("close", (code) => {
    s.running = false;
    s.exitCode = code;
    s.waitingForCode = false;
    s.child = null;
    cache.delete(p);
  });
  // Give up after 15 minutes.
  setTimeout(() => s.child?.kill("SIGTERM"), 15 * 60_000).unref();
  return publicSession(s);
}

export function sendLoginCode(p: Provider, code: string): boolean {
  const s = sessions.get(p);
  if (!s?.running || !s.child) return false;
  s.child.stdin.write(`${code.trim()}\n`);
  s.waitingForCode = false;
  return true;
}

export function cancelLogin(p: Provider) {
  const s = sessions.get(p);
  s?.child?.kill("SIGTERM");
  sessions.delete(p);
}

export async function logout(p: Provider): Promise<void> {
  cancelLogin(p);
  const args = p === "claude" ? ["auth", "logout"] : ["logout"];
  await execFileAsync(BIN[p], args, { timeout: 30000 }).catch(() => undefined);
  cache.delete(p);
}

export async function connectState(fresh = false): Promise<ConnectState> {
  const [claude, codex, codexList] = await Promise.all([providerStatus("claude", fresh), providerStatus("codex", fresh), codexModels()]);
  const out: ConnectState["sessions"] = {};
  for (const [p, s] of sessions) out[p] = publicSession(s);
  return { claude, codex, models: { claude: CLAUDE_MODELS, codex: codexList }, sessions: out };
}
