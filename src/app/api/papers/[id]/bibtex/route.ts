import type { NextRequest } from "next/server";
import { fetchBibtex, type BibtexResult } from "@/lib/reader/bibtex";
import { assertLocal } from "@/lib/reader/local-only";
import { assertId, getPaper, readDoc, readPageTexts, saveDoc, updatePaper } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Cached = BibtexResult & { key: string; at: number };

/** The paper's BibTeX from its DOI / arXiv / Semantic Scholar, cached per paper (`?refresh=1` to refetch). */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/papers/[id]/bibtex">) {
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
  // A DOI typed in later (or a renamed paper) invalidates the cached entry.
  const key = `${paper.doi ?? ""}|${paper.title}`;
  const cached = await readDoc<Cached | null>(id, "bibtex", null);
  // A fallback entry for a paper that has a DOI is retried after a day (doi.org may have been unreachable).
  const fresh = cached?.key === key && (cached.source === "doi" || !cached.doi || Date.now() - cached.at < 24 * 3600_000);
  if (fresh && !request.nextUrl.searchParams.has("refresh")) return Response.json(cached);
  const pages = await readPageTexts(id);
  const result = await fetchBibtex(paper, pages[0] ?? "");
  if (!result) return Response.json({ bibtex: null });
  if (result.doi && result.doi !== paper.doi) await updatePaper(id, { doi: result.doi });
  const value: Cached = { ...result, key: `${result.doi ?? paper.doi ?? ""}|${paper.title}`, at: Date.now() };
  await saveDoc(id, "bibtex", value);
  return Response.json(value);
}
