import "server-only";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { codexLoggedIn } from "./connect";
import type { Effort, Provider } from "./types";

/** Binary names can be overridden, e.g. CLAUDE_BIN=/usr/local/bin/claude. */
export const BIN: Record<Provider, string> = {
  claude: process.env.CLAUDE_BIN ?? "claude",
  codex: process.env.CODEX_BIN ?? "codex",
};

const TIMEOUT_MS = Number(process.env.ECLIPSE_CLI_TIMEOUT_MS ?? 10 * 60 * 1000);

export interface RunOptions {
  provider: Provider;
  model?: string;
  effort?: Effort;
  system: string;
  prompt: string;
  imagePng?: Buffer;
  signal: AbortSignal;
}

/**
 * Runs the logged-in `claude` or `codex` CLI non-interactively and yields answer text.
 * Claude streams token deltas; Codex yields the final answer once it finishes.
 * No API key is used: each CLI uses the account it is already signed in with.
 */
export async function* runCli(opts: RunOptions): AsyncGenerator<string> {
  const work = await mkdtemp(path.join(os.tmpdir(), "eclipse-"));
  try {
    let imagePath: string | undefined;
    if (opts.imagePng) {
      imagePath = path.join(work, "figure.png");
      await writeFile(imagePath, opts.imagePng);
    }
    if (opts.provider === "claude") yield* runClaude(opts, work, imagePath);
    else yield* runCodex(opts, work, imagePath);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function* runClaude(opts: RunOptions, work: string, imagePath?: string): AsyncGenerator<string> {
  const args = [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--no-session-persistence",
    "--system-prompt",
    opts.system,
  ];
  if (imagePath) {
    // Only the Read tool, so Claude can look at the cropped figure in the temp dir.
    args.push("--tools", "Read", "--allowedTools", "Read");
  } else {
    args.push("--tools", "");
  }
  if (opts.model) args.push("--model", opts.model);
  if (opts.effort) args.push("--effort", opts.effort);
  // Fable may not be on every plan: fall back to the latest Opus instead of failing.
  if (opts.model && /fable|mythos/.test(opts.model)) args.push("--fallback-model", "claude-opus-5-5");
  const prompt = imagePath
    ? `${opts.prompt}\n\nThe figure/equation image is at: ${imagePath}\nRead that image file first, then answer.`
    : opts.prompt;

  let streamed = false;
  let finalText = "";
  for await (const line of spawnLines(BIN.claude, args, prompt, work, opts.signal)) {
    let ev: ClaudeEvent;
    try {
      ev = JSON.parse(line) as ClaudeEvent;
    } catch {
      continue;
    }
    if (ev.type === "stream_event" && ev.event?.type === "content_block_delta" && ev.event.delta?.type === "text_delta") {
      streamed = true;
      yield ev.event.delta.text ?? "";
    } else if (ev.type === "stream_event" && ev.event?.type === "content_block_start" && streamed) {
      // A new text block after a tool call: separate it from the previous one.
      if (ev.event.content_block?.type === "text") yield "\n\n";
    } else if (ev.type === "result") {
      if (ev.is_error) throw new Error(ev.result || "Claude CLI returned an error");
      finalText = ev.result ?? "";
    }
  }
  if (!streamed && finalText) yield finalText;
}

interface ClaudeEvent {
  type: string;
  event?: {
    type: string;
    delta?: { type: string; text?: string };
    content_block?: { type: string };
  };
  result?: string;
  is_error?: boolean;
}

async function* runCodex(opts: RunOptions, work: string, imagePath?: string): AsyncGenerator<string> {
  if (!(await codexLoggedIn())) throw new Error("Codex가 연동되어 있지 않아요. AI 연동 메뉴에서 Codex \"연동하기\"를 눌러 주세요.");
  const outFile = path.join(work, "answer.md");
  const args = [
    "exec",
    "--skip-git-repo-check",
    "--ephemeral",
    "--sandbox",
    "read-only",
    "--color",
    "never",
    "-C",
    work,
    "-o",
    outFile,
  ];
  if (opts.model) args.push("-m", opts.model);
  if (opts.effort) args.push("-c", `model_reasoning_effort="${opts.effort}"`);
  if (imagePath) args.push("-i", imagePath);
  args.push("-");
  const prompt = `${opts.system}\n\n---\n\n${opts.prompt}\n\nAnswer directly. Do not run commands or edit files.`;
  // Drain progress output; the answer is written to outFile at the end.
  for await (const line of spawnLines(BIN.codex, args, prompt, work, opts.signal)) void line;
  const answer = (await readFile(outFile, "utf8").catch(() => "")).trim();
  if (!answer) throw new Error("Codex CLI finished without an answer");
  yield answer;
}

async function* spawnLines(bin: string, args: string[], stdin: string, cwd: string, signal: AbortSignal) {
  const child = spawn(bin, args, { cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  const kill = () => child.kill("SIGTERM");
  signal.addEventListener("abort", kill, { once: true });
  const timer = setTimeout(kill, TIMEOUT_MS);
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d: string) => {
    stderr = (stderr + d).slice(-4000);
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  child.stdin.on("error", () => undefined);
  child.stdin.end(stdin);

  try {
    child.stdout.setEncoding("utf8");
    let buf = "";
    for await (const chunk of child.stdout as AsyncIterable<string>) {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) yield line;
      }
    }
    if (buf.trim()) yield buf.trim();
    const code = await exited;
    if (signal.aborted) return;
    if (code !== 0) {
      throw new Error(`${path.basename(bin)} exited with code ${code}${stderr ? `: ${stderr.trim().slice(-800)}` : ""}`);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`'${bin}' was not found. Install it and sign in, or set ${bin === BIN.claude ? "CLAUDE_BIN" : "CODEX_BIN"}.`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", kill);
    if (child.exitCode === null) child.kill("SIGTERM");
  }
}
