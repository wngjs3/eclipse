import "server-only";
import { readCache, saveCache } from "./storage";
import type { PaperLookup } from "./types";

const UA = { "user-agent": "Eclipse/1.0 (local paper reader)" };
const S2_FIELDS = "title,authors,year,venue,abstract,tldr,citationCount,externalIds,openAccessPdf,url";

interface S2Paper {
  title?: string;
  authors?: { name: string }[];
  year?: number;
  venue?: string;
  abstract?: string | null;
  tldr?: { text?: string } | null;
  citationCount?: number;
  externalIds?: { ArXiv?: string; DOI?: string };
  openAccessPdf?: { url?: string } | null;
  url?: string;
}

const EMPTY: PaperLookup = {
  found: false,
  title: null,
  authors: [],
  year: null,
  venue: null,
  abstract: null,
  tldr: null,
  citationCount: null,
  url: null,
  pdfUrl: null,
  arxivId: null,
  source: null,
};

function fromS2(p: S2Paper): PaperLookup {
  const arxivId = p.externalIds?.ArXiv ?? null;
  return {
    found: true,
    title: p.title ?? null,
    authors: (p.authors ?? []).map((a) => a.name),
    year: p.year ?? null,
    venue: p.venue || null,
    abstract: p.abstract ?? null,
    tldr: p.tldr?.text ?? null,
    citationCount: p.citationCount ?? null,
    url: arxivId ? `https://arxiv.org/abs/${arxivId}` : (p.url ?? null),
    pdfUrl: p.openAccessPdf?.url || (arxivId ? `https://arxiv.org/pdf/${arxivId}` : null),
    arxivId,
    source: "semanticscholar",
  };
}

async function getJson<T>(url: string): Promise<T | null> {
  // Optional free key from semanticscholar.org raises the shared rate limit.
  const headers: Record<string, string> = { ...UA };
  if (process.env.S2_API_KEY && url.includes("semanticscholar.org")) headers["x-api-key"] = process.env.S2_API_KEY;
  let res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 1200));
    res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return (await res.json()) as T;
}

async function semanticScholar(q: { arxivId?: string; doi?: string; title?: string }): Promise<PaperLookup | null> {
  const base = "https://api.semanticscholar.org/graph/v1/paper";
  if (q.arxivId) {
    const p = await getJson<S2Paper>(`${base}/arXiv:${encodeURIComponent(q.arxivId)}?fields=${S2_FIELDS}`);
    if (p) return fromS2(p);
  }
  if (q.doi) {
    const p = await getJson<S2Paper>(`${base}/DOI:${encodeURIComponent(q.doi)}?fields=${S2_FIELDS}`);
    if (p) return fromS2(p);
  }
  if (q.title) {
    const r = await getJson<{ data?: S2Paper[] }>(`${base}/search/match?query=${encodeURIComponent(q.title)}&fields=${S2_FIELDS}`);
    const p = r?.data?.[0];
    if (p) return fromS2(p);
  }
  return null;
}

/** arXiv's Atom API: used when Semantic Scholar is rate-limited or has no match. */
async function arxiv(q: { arxivId?: string; title?: string }): Promise<PaperLookup | null> {
  const query = q.arxivId
    ? `id_list=${encodeURIComponent(q.arxivId)}`
    : q.title
      ? `search_query=${encodeURIComponent(`ti:"${q.title.replace(/"/g, "")}"`)}&max_results=1`
      : null;
  if (!query) return null;
  const res = await fetch(`https://export.arxiv.org/api/query?${query}`, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`arxiv ${res.status}`);
  const xml = await res.text();
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(xml)?.[1];
  if (!entry) return null;
  const pick = (t: string) => new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(entry)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
  const idUrl = pick("id") ?? "";
  const id = /abs\/([^v\s]+)(v\d+)?/.exec(idUrl)?.[1] ?? q.arxivId ?? null;
  const title = pick("title");
  if (!title || /^Error$/i.test(title)) return null;
  const authors = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => m[1].trim());
  const published = pick("published");
  return {
    found: true,
    title,
    authors,
    year: published ? Number(published.slice(0, 4)) : null,
    venue: "arXiv",
    abstract: pick("summary"),
    tldr: null,
    citationCount: null,
    url: id ? `https://arxiv.org/abs/${id}` : idUrl || null,
    pdfUrl: id ? `https://arxiv.org/pdf/${id}` : null,
    arxivId: id,
    source: "arxiv",
  };
}

/**
 * Looks up a cited paper by arXiv ID, DOI or title. Results (including misses) are cached
 * on disk so reopening a paper does not hit the APIs again.
 */
export async function lookupPaper(q: { arxivId?: string; doi?: string; title?: string }): Promise<PaperLookup> {
  const key = JSON.stringify([q.arxivId ?? "", q.doi ?? "", (q.title ?? "").toLowerCase().replace(/\W+/g, " ").trim()]);
  const cache = await readCache<Record<string, PaperLookup & { at: number }>>("lookup-cache", {});
  const hit = cache[key];
  if (hit && (hit.found || Date.now() - hit.at < 24 * 3600_000)) return hit;

  let result: PaperLookup | null = null;
  const errors: string[] = [];
  try {
    result = await semanticScholar(q);
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (!result) {
    try {
      result = await arxiv(q);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  if (!result && errors.length === 2) throw new Error(`논문 정보를 가져오지 못했어요 (${errors.join(", ")})`);
  const value = result ?? EMPTY;
  const fresh = await readCache<Record<string, PaperLookup & { at: number }>>("lookup-cache", {});
  fresh[key] = { ...value, at: Date.now() };
  await saveCache("lookup-cache", fresh);
  return value;
}
