import type { NextRequest } from "next/server";
import { cleanDoi, isDoi } from "@/lib/reader/bibtex";
import { assertLocal } from "@/lib/reader/local-only";
import { assertId, cleanFolder, deletePaper, getPaper, updatePaper } from "@/lib/reader/storage";
import type { PaperMeta } from "@/lib/reader/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/papers/[id]">) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    assertId(id);
  } catch {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }
  const paper = await getPaper(id);
  return paper ? Response.json(paper) : Response.json({ error: "not found" }, { status: 404 });
}

const EDITABLE: (keyof PaperMeta)[] = ["title", "lastPage", "lastOpenedAt", "pages", "folder", "tags", "favorite", "authors", "year", "titleSource", "memo", "citations", "doi"];

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/papers/[id]">) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    assertId(id);
    const body = (await request.json()) as Partial<PaperMeta>;
    const patch: Partial<PaperMeta> = {};
    for (const k of EDITABLE) if (k in body) Object.assign(patch, { [k]: body[k] });
    if (typeof patch.title === "string") patch.title = patch.title.trim().slice(0, 300) || "Untitled";
    if ("folder" in patch) patch.folder = cleanFolder(patch.folder);
    if ("tags" in patch)
      patch.tags = Array.isArray(patch.tags)
        ? [...new Set(patch.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 30)
        : [];
    if ("favorite" in patch) patch.favorite = !!patch.favorite;
    if ("authors" in patch) patch.authors = String(patch.authors ?? "").slice(0, 500);
    if ("memo" in patch) patch.memo = String(patch.memo ?? "").slice(0, 2000);
    if ("doi" in patch) {
      const d = cleanDoi(String(patch.doi ?? ""));
      if (d && !isDoi(d)) throw new Error("DOI 형식이 아니에요 (예: 10.1007/s00221-024-06789-0)");
      patch.doi = d || undefined;
    }
    if ("citations" in patch) {
      patch.citations = Number.isInteger(patch.citations) && Number(patch.citations) >= 0 ? patch.citations : null;
      patch.citationsAt = new Date().toISOString();
    }
    if ("year" in patch) patch.year = Number.isInteger(patch.year) ? patch.year : null;
    if ("titleSource" in patch && !["file", "pdf", "page", "lookup", "user"].includes(String(patch.titleSource))) delete patch.titleSource;
    const paper = await updatePaper(id, patch);
    return paper ? Response.json(paper) : Response.json({ error: "not found" }, { status: 404 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/papers/[id]">) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    assertId(id);
  } catch {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }
  return (await deletePaper(id)) ? new Response(null, { status: 204 }) : Response.json({ error: "not found" }, { status: 404 });
}
