import type { NextRequest } from "next/server";
import { bibView, loadBib, saveCustomBib, writeLibraryBib } from "@/lib/reader/bibExport";
import { assertLocal } from "@/lib/reader/local-only";
import { assertId, getPaper } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function paperOr404(request: NextRequest, id: string) {
  const denied = assertLocal(request);
  if (denied) return { error: denied };
  try {
    assertId(id);
  } catch {
    return { error: Response.json({ error: "invalid id" }, { status: 400 }) };
  }
  const paper = await getPaper(id);
  return paper ? { paper } : { error: Response.json({ error: "not found" }, { status: 404 }) };
}

/** The paper's BibTeX (`?refresh=1` to look it up again). */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/papers/[id]/bibtex">) {
  const { id } = await ctx.params;
  const r = await paperOr404(request, id);
  if (r.error) return r.error;
  const doc = await loadBib(r.paper, request.nextUrl.searchParams.has("refresh"));
  void writeLibraryBib().catch(() => undefined);
  return Response.json(bibView(doc));
}

/** Save your own version of the entry (`{ bibtex }`), or `{ bibtex: null }` to go back to the generated one. */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/papers/[id]/bibtex">) {
  const { id } = await ctx.params;
  const r = await paperOr404(request, id);
  if (r.error) return r.error;
  const body = (await request.json().catch(() => ({}))) as { bibtex?: string | null };
  const text = typeof body.bibtex === "string" ? body.bibtex.trim().slice(0, 20000) : "";
  try {
    const doc = await saveCustomBib(r.paper, text || null);
    void writeLibraryBib().catch(() => undefined);
    return Response.json(bibView(doc));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
