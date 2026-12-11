import "server-only";
import { semanticScholar } from "./lookup";
import { arxivIdOf, isPlaceholderTitle, sameTitle } from "./paperTitle";
import { listPapers, updatePaper } from "./storage";
import type { PaperMeta } from "./types";

const DAY = 24 * 3600_000;

/** Identifiers in a paper's source URL: DOI (doi.org, publisher links) and PubMed Central id. */
export function idsFromSource(source: string | null) {
  const s = source ? safeDecode(source) : "";
  const doi = /\b(10\.\d{4,9}\/[^\s?#"<>]+)/.exec(s)?.[1]?.replace(/\.pdf$/i, "").replace(/\/(?:pdf|full|abstract|epdf)$/i, "");
  const pmcid = /\bPMC\d{4,9}\b/i.exec(s)?.[0]?.toUpperCase();
  return { doi, pmcid };
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Counts older than a week (misses: three days) are looked up again. */
export function citationsStale(p: PaperMeta, now = Date.now()) {
  if (!p.citationsAt) return true;
  const age = now - Date.parse(p.citationsAt);
  return age > (p.citations == null ? 3 : 7) * DAY;
}

async function countFor(p: PaperMeta): Promise<number | null | undefined> {
  const arxivId = arxivIdOf(p.source, p.fileName) ?? undefined;
  const ids = idsFromSource(p.source);
  const doi = p.doi || ids.doi;
  const pmcid = ids.pmcid;
  const title = isPlaceholderTitle(p.title, p.fileName) ? undefined : p.title;
  if (!arxivId && !doi && !pmcid && !title) return null;
  try {
    const r = await semanticScholar({ arxivId, doi, pmcid, title });
    if (!r) return null;
    // A title-only match must really be this paper.
    if (!arxivId && !doi && !pmcid && !(r.title && title && sameTitle(r.title, title))) return null;
    return r.citationCount ?? null;
  } catch {
    return undefined; // rate-limited or offline: try again next time
  }
}

let running: Promise<void> | null = null;

/** Refreshes up to `limit` stale counts, one request at a time (the free API is rate-limited). */
export async function refreshCitations(limit = 5): Promise<{ counts: Record<string, number | null>; remaining: number }> {
  if (!running) {
    running = (async () => {
      const stale = (await listPapers()).filter((p) => citationsStale(p));
      for (const p of stale.slice(0, limit)) {
        const n = await countFor(p);
        if (n !== undefined) await updatePaper(p.id, { citations: n, citationsAt: new Date().toISOString() });
        else break; // stop on rate limits instead of hammering the API
      }
    })().finally(() => (running = null));
  }
  await running;
  const papers = await listPapers();
  const counts: Record<string, number | null> = {};
  for (const p of papers) if (p.citationsAt) counts[p.id] = p.citations ?? null;
  return { counts, remaining: papers.filter((p) => citationsStale(p)).length };
}
