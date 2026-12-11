import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { listPapers, readPageTexts } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface TextHit {
  id: string;
  page: number; // first page with a match
  count: number; // matches in the whole paper
  snippet: string;
}

const norm = (s: string) => s.replace(/-\n(?=[a-z])/g, "").replace(/\s+/g, " ");

/** Full-text search over every paper's extracted text (`?q=`): one hit per paper, with a snippet. */
export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 200);
  if (q.length < 2) return Response.json({ hits: [] });
  const hits: TextHit[] = [];
  for (const p of await listPapers()) {
    const pages = await readPageTexts(p.id).catch(() => [] as string[]);
    let first: TextHit | null = null;
    let count = 0;
    pages.forEach((raw, i) => {
      const text = norm(raw);
      const low = text.toLowerCase();
      for (let at = low.indexOf(q); at >= 0; at = low.indexOf(q, at + q.length)) {
        count++;
        if (!first) {
          const from = Math.max(0, at - 40);
          first = {
            id: p.id,
            page: i + 1,
            count: 0,
            snippet: `${from > 0 ? "…" : ""}${text.slice(from, at + q.length + 90).trim()}…`,
          };
        }
      }
    });
    if (first) hits.push({ ...(first as TextHit), count });
  }
  return Response.json({ hits });
}
