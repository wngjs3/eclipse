import "server-only";
import { execFile, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Provider } from "./types";

/**
 * Finds the `claude` / `codex` command. The server's PATH is often not the terminal's: started at login,
 * or with another Node, it lacks the folder where npm, nvm, Homebrew… put the command.
 */
export interface Cli {
  file: string;
  env: NodeJS.ProcessEnv;
  /** First line of `--version`; null when the command is missing or doesn't run. */
  version: string | null;
  /** Found, but it doesn't run: what it said. */
  problem: string | null;
}

const OVERRIDE: Record<Provider, string | undefined> = { claude: process.env.CLAUDE_BIN, codex: process.env.CODEX_BIN };

const list = (dir: string) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Where installers put commands, besides the PATH. */
function usualDirs(): string[] {
  const home = os.homedir();
  const versions = (dir: string, ...rest: string[]) =>
    list(dir)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((v) => path.join(dir, v, ...rest));
  return [
    path.join(home, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.dirname(process.execPath),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, "Library", "pnpm"),
    path.join(home, ".local", "share", "pnpm"),
    path.join(home, ".claude", "local"),
    ...versions(path.join(home, ".nvm", "versions", "node"), "bin"),
    ...versions(path.join(home, ".local", "share", "fnm", "node-versions"), "installation", "bin"),
    ...versions(path.join(home, "Library", "Application Support", "fnm", "node-versions"), "installation", "bin"),
  ];
}

/** The copy of the command inside the desktop app and the editor extension. */
function bundled(p: Provider): string[] {
  if (p !== "codex") return [];
  const home = os.homedir();
  const apps = ["/Applications", path.join(home, "Applications")].flatMap((d) => ["Codex.app", "ChatGPT.app"].map((a) => path.join(d, a, "Contents", "Resources", "codex")));
  const extensions = [".vscode", ".cursor"].flatMap((e) => {
    const dir = path.join(home, e, "extensions");
    return list(dir)
      .filter((x) => x.startsWith("openai.chatgpt-"))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .flatMap((x) => list(path.join(dir, x, "bin")).map((arch) => path.join(dir, x, "bin", arch, "codex")));
  });
  return [...apps, ...extensions];
}

/** Asks the user's own shell, whose start-up files may add any folder to the PATH. */
function fromShell(name: string): Promise<string[]> {
  const shell = process.env.SHELL;
  if (process.platform === "win32" || !shell) return Promise.resolve([]);
  return new Promise((resolve) => {
    // Detached: an interactive shell must not take over the terminal Eclipse runs in.
    const child = spawn(/*turbopackIgnore: true*/ shell, ["-ilc", `command -v ${name}`], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 6000);
    child.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.on("error", () => resolve([]));
    child.on("close", () => {
      clearTimeout(timer);
      resolve(out.split("\n").map((l) => l.trim()).filter((l) => path.isAbsolute(l) && existsSync(l)));
    });
  });
}

function tryRun(file: string, env: NodeJS.ProcessEnv): Promise<{ version: string | null; missing: boolean; problem: string | null }> {
  return new Promise((resolve) =>
    execFile(/*turbopackIgnore: true*/ file, ["--version"], { env, timeout: 15000 }, (err, stdout, stderr) => {
      if (!err) return resolve({ version: stdout.trim().split("\n")[0] ?? "", missing: false, problem: null });
      if (err.code === "ENOENT") return resolve({ version: null, missing: true, problem: null });
      const lines = `${stderr}\n${stdout}`.split("\n").map((l) => l.trim()).filter(Boolean);
      // Node prints the source line before the message ("throw new Error(" … "Error: Missing …").
      const said = lines.find((l) => /^(\w*error|dyld\S*):\s/i.test(l)) ?? lines.find((l) => /error|missing|not found|not loaded|no such file|required|unsupported/i.test(l)) ?? lines[0];
      const problem = said ?? (err.killed ? "15초 동안 응답이 없어요" : err.signal ? `실행하자마자 종료됐어요 (${err.signal})` : err.message.split("\n")[0]);
      resolve({ version: null, missing: false, problem: problem.slice(0, 300) });
    }),
  );
}

async function locate(p: Provider): Promise<Cli> {
  const PATH = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const withPath = (dirs: string[]): NodeJS.ProcessEnv => ({ ...process.env, PATH: [...new Set(dirs)].join(path.delimiter) });
  const tried = new Set<string>();
  let broken: Cli | null = null;

  const attempt = async (files: string[]): Promise<Cli | null> => {
    for (const file of files) {
      if (tried.has(file)) continue;
      tried.add(file);
      const dir = path.isAbsolute(file) ? [path.dirname(file)] : [];
      // npm's commands run on the first `node` of the PATH: the one beside them, then the one Eclipse runs on.
      const envs = [withPath([...PATH, ...dir, ...usualDirs()]), withPath([...dir, ...PATH]), withPath([path.dirname(process.execPath), ...PATH])];
      for (const env of envs) {
        const r = await tryRun(file, env);
        if (r.version !== null) return { file, env, version: r.version, problem: null };
        if (r.missing) break;
        broken ??= { file, env, version: null, problem: r.problem };
      }
    }
    return null;
  };

  const override = OVERRIDE[p];
  if (override) return (await attempt([override])) ?? broken ?? { file: override, env: process.env, version: null, problem: null };
  const inDirs = [...PATH, ...usualDirs()].map((d) => path.join(d, p)).filter((f) => existsSync(f));
  return (
    // On Windows the command may be found only by its bare name.
    (await attempt(process.platform === "win32" ? [p, ...inDirs] : inDirs)) ??
    (await attempt(await fromShell(p))) ??
    (await attempt(bundled(p).filter((f) => existsSync(f)))) ??
    broken ?? { file: p, env: process.env, version: null, problem: null }
  );
}

const found = new Map<Provider, { at: number; value: Cli }>();
const searching = new Map<Provider, Promise<Cli>>();

/** The command to run. A working one is remembered for 10 minutes, a failed search for 30 seconds. */
export async function findCli(p: Provider, fresh = false): Promise<Cli> {
  const hit = found.get(p);
  const good = hit?.value.version != null && (!path.isAbsolute(hit.value.file) || existsSync(hit.value.file));
  if (hit && !fresh && Date.now() - hit.at < (good ? 10 * 60_000 : 30_000) && (good || hit.value.version === null)) return hit.value;
  let search = searching.get(p);
  if (!search) {
    search = locate(p).finally(() => searching.delete(p));
    searching.set(p, search);
  }
  const value = await search;
  found.set(p, { at: Date.now(), value });
  return value;
}
