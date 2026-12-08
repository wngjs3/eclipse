import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { resolvePaperUrl } from "@/lib/reader/lookup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Opens a cited paper on the web. `?arxiv=` / `?doi=` / `?url=` / `?title=`.
 * Without `resolve=1` it returns a tiny "찾는 중" page that opens instantly in a new tab and then
 * jumps to the paper; with `resolve=1` it returns `{ url }`.
 */
export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const sp = request.nextUrl.searchParams;
  if (sp.get("resolve") === "1") {
    const url = await resolvePaperUrl({
      arxivId: sp.get("arxiv")?.trim().slice(0, 40) || undefined,
      doi: sp.get("doi")?.trim().slice(0, 200) || undefined,
      url: sp.get("url")?.trim().slice(0, 2000) || undefined,
      title: sp.get("title")?.trim().slice(0, 400) || undefined,
    });
    return Response.json({ url });
  }
  const title = (sp.get("title") ?? "").slice(0, 200).replace(/[<>&"]/g, "");
  const next = new URLSearchParams(sp);
  next.set("resolve", "1");
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>논문 찾는 중…</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:15px/1.6 -apple-system,"Apple SD Gothic Neo",sans-serif;display:grid;place-items:center;height:100vh;margin:0;color:#444;background:#f7f8fa}
.b{text-align:center;max-width:520px;padding:24px}.s{width:22px;height:22px;border:3px solid #ddd;border-top-color:#7c3aed;border-radius:50%;animation:r 0.8s linear infinite;margin:0 auto 14px}
@keyframes r{to{transform:rotate(360deg)}}small{color:#999}</style></head>
<body><div class="b"><div class="s"></div><div>논문을 찾고 있어요…</div><small>${title}</small></div>
<script>fetch(${JSON.stringify(`/api/open?${next.toString()}`)}).then(function(r){return r.json()}).then(function(d){location.replace(d.url)}).catch(function(){location.replace(${JSON.stringify(`https://scholar.google.com/scholar?q=${encodeURIComponent(sp.get("title") ?? "")}`)})});</script>
</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
