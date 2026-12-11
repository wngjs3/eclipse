import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { lookupPaper } from "@/lib/reader/lookup";
import { arxivIdOf, isPlaceholderTitle } from "@/lib/reader/paperTitle";
import { addPaper, findBySource, listPapers, updatePaper } from "@/lib/reader/storage";
import type { PaperMeta } from "@/lib/reader/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 150 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const papers = await listPapers();
  // arXiv papers still named after their file ("1706.03762"): look up real titles in the background.
  const unnamed = papers.filter((p) => p.titleSource !== "user" && arxivIdOf(p.source, p.fileName) && isPlaceholderTitle(p.title, p.fileName));
  if (unnamed.length && !naming) {
    naming = (async () => {
      for (const p of unnamed.slice(0, 10)) await nameFromArxiv(p);
    })().finally(() => (naming = null));
  }
  return Response.json(papers);
}

let naming: Promise<void> | null = null;

/** Add a paper: multipart form with `file`, or JSON `{ url }` (arXiv abs/pdf links and direct PDF links). */
export async function POST(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  try {
    const type = request.headers.get("content-type") ?? "";
    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("no file");
      if (file.size > MAX_BYTES) throw new Error("file is larger than 150 MB");
      // `source` is sent by the Chrome extension: the page the PDF came from.
      const source = typeof form.get("source") === "string" ? String(form.get("source")).slice(0, 2000) : null;
      const existing = source ? await findBySource(source) : null;
      if (existing) return Response.json(existing, { status: 200 });
      const meta = await addPaper(Buffer.from(await file.arrayBuffer()), file.name || "paper.pdf", source);
      return Response.json(await nameFromArxiv(meta), { status: 201 });
    }
    const { url } = (await request.json()) as { url?: string };
    const pdfUrl = normalizePdfUrl(url ?? "");
    const existing = (await findBySource(url ?? "")) ?? (await findBySource(pdfUrl));
    if (existing) return Response.json(existing, { status: 200 });
    const res = await fetch(pdfUrl, { redirect: "follow", headers: { "user-agent": "Eclipse/1.0" } });
    if (!res.ok) throw new Error(`download failed (${res.status})`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) throw new Error("file is larger than 150 MB");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error("file is larger than 150 MB");
    const name = decodeURIComponent(new URL(pdfUrl).pathname.split("/").pop() || "paper") .replace(/(\.pdf)?$/i, ".pdf");
    const meta = await addPaper(buf, name, url ?? pdfUrl);
    return Response.json(await nameFromArxiv(meta), { status: 201 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}

function normalizePdfUrl(raw: string): string {
  const s = raw.trim();
  const arxivId = /^(?:arxiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i.exec(s);
  if (arxivId) return `https://arxiv.org/pdf/${arxivId[1]}`;
  const u = new URL(s);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("only http(s) URLs are supported");
  if (/(^|\.)arxiv\.org$/.test(u.hostname)) {
    const m = /\/(?:abs|pdf|html)\/([^/?#]+?)(?:\.pdf)?$/.exec(u.pathname);
    if (m) return `https://arxiv.org/pdf/${m[1]}`;
  }
  return u.toString();
}

/** arXiv papers arrive named like "1608.07187v4": give them their real title, authors and year right away. */
async function nameFromArxiv(meta: PaperMeta): Promise<PaperMeta> {
  const arxiv = arxivIdOf(meta.source, meta.fileName);
  if (!arxiv || !isPlaceholderTitle(meta.title, meta.fileName)) return meta;
  try {
    const l = await lookupPaper({ arxivId: arxiv });
    if (!l.found || !l.title) return meta;
    const names = l.authors;
    const authors = names.length > 3 ? `${names.slice(0, 3).join(", ")} 외 ${names.length - 3}명` : names.join(", ");
    const citations = l.citationCount != null ? { citations: l.citationCount, citationsAt: new Date().toISOString() } : {};
    return (await updatePaper(meta.id, { title: l.title, titleSource: "lookup", authors, year: l.year, ...citations })) ?? meta;
  } catch {
    return meta; // offline: the reader fixes the title when the paper is opened
  }
}
