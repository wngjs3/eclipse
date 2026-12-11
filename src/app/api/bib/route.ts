import type { NextRequest } from "next/server";
import { bibEntries, LIBRARY_BIB, writeLibraryBib } from "@/lib/reader/bibExport";
import { assertLocal } from "@/lib/reader/local-only";
import { listPapers } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * BibTeX for several papers: `{ ids: [...] }` (in that order). Entries not looked up yet are fetched now,
 * one at a time. Also refreshes ~/Eclipse/library.bib.
 */
export async function POST(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 2000) : [];
  const byId = new Map((await listPapers()).map((p) => [p.id, p]));
  const papers = ids.map((id) => byId.get(id)).filter((p) => p !== undefined);
  const { entries, missing } = await bibEntries(papers, true);
  await writeLibraryBib().catch(() => undefined);
  return Response.json({ bib: entries.join("\n\n") + (entries.length ? "\n" : ""), count: entries.length, missing, libraryFile: LIBRARY_BIB });
}
