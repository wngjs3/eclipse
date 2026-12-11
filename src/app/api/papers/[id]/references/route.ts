import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { parseReferences } from "@/lib/reader/references";
import { assertId, getPaper, readDoc, readPageTexts, saveDoc } from "@/lib/reader/storage";
import type { ReferenceList } from "@/lib/reader/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Bump when parseReferences changes so cached lists are re-parsed. */
const PARSER_VERSION = 3;

/** The paper's reference list, parsed from its text once and then cached (`?refresh=1` re-parses). */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/papers/[id]/references">) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    assertId(id);
  } catch {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }
  if (!(await getPaper(id))) return Response.json({ error: "not found" }, { status: 404 });
  const refresh = request.nextUrl.searchParams.get("refresh") === "1";
  const cached = refresh ? null : await readDoc<ReferenceList | null>(id, "references", null);
  if (cached && cached.v === PARSER_VERSION) return Response.json(cached);
  const pages = await readPageTexts(id);
  if (pages.length === 0) return Response.json({ style: "none", items: [] } satisfies ReferenceList);
  const list: ReferenceList = { ...parseReferences(pages), v: PARSER_VERSION };
  await saveDoc(id, "references", list);
  return Response.json(list);
}
