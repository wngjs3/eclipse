import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { assertId, deletePaper, getPaper, updatePaper } from "@/lib/reader/storage";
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

const EDITABLE: (keyof PaperMeta)[] = ["title", "lastPage", "lastOpenedAt", "pages"];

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
