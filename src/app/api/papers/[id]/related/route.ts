import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { relatedPapers, type RelatedPapers } from "@/lib/reader/lookup";
import { assertId, getPaper, readDoc, saveDoc } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WEEK = 7 * 24 * 3600_000;

/** Recommended and citing papers for a library paper; cached per paper for a week (`?refresh=1` to refetch). */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/papers/[id]/related">) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    assertId(id);
  } catch {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }
  const paper = await getPaper(id);
  if (!paper) return Response.json({ error: "not found" }, { status: 404 });
  const cached = await readDoc<RelatedPapers | null>(id, "related", null);
  if (cached && Date.now() - cached.at < WEEK && !request.nextUrl.searchParams.has("refresh")) return Response.json(cached);
  const arxivId = /(\d{4}\.\d{4,5})/.exec(paper.source ?? "")?.[1] ?? /(\d{4}\.\d{4,5})/.exec(paper.fileName)?.[1];
  try {
    const keywords = await readDoc<{ term: string }[] | null>(id, "keywords", null);
    const terms = Array.isArray(keywords) ? keywords.map((k) => k.term).filter((t) => typeof t === "string") : [];
    const result = await relatedPapers({ arxivId, title: paper.title, terms });
    if (result.recommended.length || result.citing.length) await saveDoc(id, "related", result);
    return Response.json(result);
  } catch (e) {
    if (cached) return Response.json(cached);
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
