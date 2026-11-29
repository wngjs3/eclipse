import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { addPaper, findBySource, listPapers } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 150 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  return Response.json(await listPapers());
}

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
      return Response.json(meta, { status: 201 });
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
    return Response.json(meta, { status: 201 });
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
