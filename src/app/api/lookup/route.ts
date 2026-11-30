import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { lookupPaper } from "@/lib/reader/lookup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Metadata for a cited paper: `?arxiv=` / `?doi=` / `?title=` (Semantic Scholar, then arXiv). */
export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const sp = request.nextUrl.searchParams;
  const q = {
    arxivId: sp.get("arxiv")?.trim().slice(0, 40) || undefined,
    doi: sp.get("doi")?.trim().slice(0, 200) || undefined,
    title: sp.get("title")?.trim().slice(0, 400) || undefined,
  };
  if (!q.arxivId && !q.doi && !q.title) return Response.json({ error: "arxiv, doi or title required" }, { status: 400 });
  try {
    return Response.json(await lookupPaper(q));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
