import type { NextRequest } from "next/server";
import { runCli } from "@/lib/reader/cli";
import { claudeModels, codexModels } from "@/lib/reader/connect";
import { buildPrompt, paperContext } from "@/lib/reader/prompts";
import { pageSentences } from "@/lib/reader/sentences";
import { assertId, getPaper, readPageTexts } from "@/lib/reader/storage";
import { EFFORTS, type AiRequest } from "@/lib/reader/types";
import { assertLocal } from "@/lib/reader/local-only";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TASKS = new Set(["explain", "translate", "translate-page", "summary", "chat", "figure", "keywords", "tldr", "ref-summary", "auto-highlight"]);

// The reader streams AI answers from the same server under its other local name (127.0.0.1 ↔ localhost),
// so Chrome's limit of 6 connections per host doesn't hold up ordinary requests. That is cross-origin,
// so local pages are allowed here (assertLocal still rejects anything else).
const LOCAL_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
function withCors(request: NextRequest, res: Response): Response {
  const origin = request.headers.get("origin");
  if (origin && LOCAL_ORIGIN.test(origin)) {
    res.headers.set("access-control-allow-origin", origin);
    res.headers.append("vary", "Origin");
  }
  return res;
}

export function OPTIONS(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  return withCors(
    request,
    new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-methods": "POST",
        "access-control-allow-headers": "content-type",
        "access-control-allow-private-network": "true",
        "access-control-max-age": "600",
      },
    }),
  );
}

export async function POST(request: NextRequest) {
  return withCors(request, await answer(request));
}

/** Streams the CLI's answer as plain text. Errors after the stream starts are appended as "\n\n[오류] ...". */
async function answer(request: NextRequest): Promise<Response> {
  const denied = assertLocal(request);
  if (denied) return denied;

  let body: AiRequest;
  try {
    body = (await request.json()) as AiRequest;
    assertId(body.paperId);
    if (body.provider !== "claude" && body.provider !== "codex") throw new Error("provider must be claude or codex");
    if (!TASKS.has(body.task)) throw new Error("unknown task");
    if (body.model && !/^[\w.:\-[\]]{1,80}$/.test(body.model)) throw new Error("invalid model name");
    if (body.effort && !EFFORTS.includes(body.effort)) throw new Error("invalid effort");
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  if (!(await getPaper(body.paperId))) return Response.json({ error: "paper not found" }, { status: 404 });

  const pages = await readPageTexts(body.paperId);
  if (pages.length === 0 && body.task !== "figure" && body.task !== "ref-summary") {
    return Response.json({ error: "paper text not extracted yet" }, { status: 409 });
  }

  let imagePng: Buffer | undefined;
  if (body.task === "figure") {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body.image ?? "");
    if (!m) return Response.json({ error: "figure task needs a PNG data URL" }, { status: 400 });
    imagePng = Buffer.from(m[1], "base64");
  }

  // No model chosen = the newest one, from each CLI's own list: the latest Opus for Claude, the top one for Codex.
  const model =
    body.model || (await (body.provider === "claude" ? claudeModels() : codexModels()))[0]?.id || undefined;

  // "참고 논문 추가": other library papers as extra context (trimmed so the main paper keeps priority).
  if (body.task === "chat" && Array.isArray(body.refPaperIds) && body.refPaperIds.length) {
    const ids = body.refPaperIds.filter((x) => typeof x === "string" && x !== body.paperId).slice(0, 3);
    body.refPapers = [];
    for (const rid of ids) {
      try {
        assertId(rid);
        const meta = await getPaper(rid);
        const texts = await readPageTexts(rid);
        if (meta && texts.length) body.refPapers.push({ title: meta.title, text: paperContext(texts, 40_000) });
      } catch {
        /* skip unknown ids */
      }
    }
  } else body.refPapers = undefined;

  const { system, prompt } = buildPrompt(body, pages);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // translate-page: the model writes {"i","p","t"} by sentence number; send {"p","h","s","t"}
      // lines with the original sentence filled in, as soon as each line is complete.
      const sentences = body.task === "translate-page" ? pageSentences(pages[(body.page ?? 1) - 1] ?? "") : null;
      let pending = "";
      const convert = (text: string, flush = false) => {
        if (!sentences) return text;
        pending += text;
        const lines = pending.split("\n");
        pending = flush ? "" : (lines.pop() ?? "");
        let out = "";
        for (const line of lines) {
          const l = line.trim();
          if (!l.startsWith("{")) continue;
          try {
            const o = JSON.parse(l) as { i?: number; p?: number; h?: boolean; t?: string };
            const s = sentences[(o.i ?? 0) - 1];
            if (!s || typeof o.t !== "string") continue;
            // Parts are translated separately, so their paragraph numbers are made distinct.
            const p = (Number(o.p) || 0) + (body.part ?? 0) * 1000;
            out += JSON.stringify({ p, ...(o.h ? { h: true } : {}), s, t: o.t }) + "\n";
          } catch {
            /* not a complete JSON line */
          }
        }
        return out;
      };
      try {
        for await (const chunk of runCli({
          provider: body.provider,
          model,
          effort: body.effort || undefined,
          system,
          prompt,
          imagePng,
          signal: request.signal,
        })) {
          const out = convert(chunk);
          if (out) controller.enqueue(encoder.encode(out));
        }
        const rest = convert("\n", true);
        if (rest) controller.enqueue(encoder.encode(rest));
      } catch (e) {
        if (!request.signal.aborted) controller.enqueue(encoder.encode(`\n\n[오류] ${(e as Error).message}`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
