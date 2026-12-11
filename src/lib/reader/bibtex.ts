import "server-only";
import { idsFromSource } from "./citations";
import { getJson } from "./lookup";
import { arxivIdOf, isPlaceholderTitle, sameTitle } from "./paperTitle";
import { type BibKind, isArxivVenue, parseBibtex, splitAuthors, styleBibtex } from "./bibStyle";
import type { PaperMeta } from "./types";

export interface BibtexResult {
  /** The entry in the house style (full venue names, fixed field sets, no url). */
  bibtex: string;
  /** The entry as the source publishes it, for reference. */
  original: string | null;
  /** Where the data came from. */
  source: "dblp" | "doi" | "arxiv" | "semanticscholar" | "metadata";
  kind: BibKind;
  doi: string | null;
  /** False when Semantic Scholar couldn't be asked (rate limit / offline): conference or journal may be unknown. */
  complete: boolean;
}

const UA = { "user-agent": "Eclipse/1.0 (local paper reader)" };

export function cleanDoi(s: string): string {
  let d = s
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "")
    .replace(/\.pdf$/i, "")
    .replace(/[.,;:\]}>]+$/, "");
  // Elsevier DOIs contain "(95)": only drop a closing parenthesis that has no partner.
  while (d.endsWith(")") && (d.match(/\(/g)?.length ?? 0) < (d.match(/\)/g)?.length ?? 0)) d = d.slice(0, -1).replace(/[.,;:]+$/, "");
  return d;
}

export const isDoi = (s: string) => /^10\.\d{4,9}\/\S+$/.test(s);

/** The DOI printed on the first page ("https://doi.org/10.1007/…", "DOI: 10.…", "Digital Object Identifier 10.…"). */
export function doiInText(text: string): string | null {
  const m = /(?:doi\.org\/|\bdoi\s*:?\s*|Digital Object Identifier\s*)(10\.\d{4,9}\/[^\s"<>]+)/i.exec(text);
  return m ? cleanDoi(m[1]) : null;
}

/** Reformats a one-line BibTeX entry (as the DOI registry returns it) into the usual one-field-per-line layout. */
export function formatBibtex(raw: string): string {
  const s = raw.trim();
  const head = /^@(\w+)\s*\{\s*([^,\s]*)\s*,/.exec(s);
  if (!head) return s;
  const fields: string[] = [];
  let i = head[0].length;
  while (i < s.length) {
    const name = /^\s*([A-Za-z][\w-]*)\s*=\s*/.exec(s.slice(i));
    if (!name) break;
    i += name[0].length;
    let value = "";
    if (s[i] === "{") {
      let depth = 0;
      const start = i;
      for (; i < s.length; i++) {
        if (s[i] === "{") depth++;
        else if (s[i] === "}" && --depth === 0) break;
      }
      value = s.slice(start, ++i);
    } else if (s[i] === '"') {
      const start = i++;
      while (i < s.length && !(s[i] === '"' && s[i - 1] !== "\\")) i++;
      value = s.slice(start, ++i);
    } else {
      const m = /^[^,}]+/.exec(s.slice(i));
      value = (m?.[0] ?? "").trim();
      i += m?.[0].length ?? 0;
    }
    fields.push(`  ${name[1]} = ${value.replace(/\s+/g, " ")}`);
    const sep = /^\s*,?/.exec(s.slice(i));
    i += sep?.[0].length ?? 0;
  }
  if (!fields.length) return s;
  return `@${head[1]}{${head[2]},\n${fields.join(",\n")}\n}`;
}

async function text(url: string, accept: string): Promise<string | null> {
  const res = await fetch(url, { headers: { ...UA, accept }, redirect: "follow", signal: AbortSignal.timeout(10000) });
  if (!res.ok) return null;
  const body = (await res.text()).trim();
  return body.startsWith("@") ? body : null;
}

const safe = async <T>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch {
    return null;
  }
};

interface S2Meta {
  title?: string;
  year?: number;
  venue?: string;
  authors?: { name: string }[];
  publicationVenue?: { name?: string; type?: string } | null;
  publicationTypes?: string[] | null;
  journal?: { name?: string; volume?: string; pages?: string } | null;
  externalIds?: { DOI?: string; ArXiv?: string; DBLP?: string };
  citationStyles?: { bibtex?: string };
}

/** Year of an arXiv id (1706.03762 → 2017): the preprint year, not the latest revision's. */
const arxivYear = (id: string | null) => {
  const m = /^(\d{2})(\d{2})\./.exec(id ?? "");
  return m ? 2000 + Number(m[1]) : null;
};

const CONF_TYPES = new Set(["inproceedings", "incollection", "conference", "proceedings"]);

/**
 * The paper's BibTeX, written in one consistent style (see bibStyle.ts), plus the entry it was built from.
 * Data: the DOI registry (doi.org — what bibtex.org's DOI import uses), DBLP when reachable, Semantic Scholar
 * (conference vs journal, full venue name) and arXiv. Falls back to the library's own metadata.
 */
export async function fetchBibtex(paper: PaperMeta, firstPage: string): Promise<BibtexResult> {
  const arxiv = arxivIdOf(paper.source, paper.fileName);
  const ids = idsFromSource(paper.source);
  let doi = paper.doi || ids.doi || doiInText(firstPage) || null;

  // Semantic Scholar: venue type and full name, DOI and DBLP key.
  const base = "https://api.semanticscholar.org/graph/v1/paper";
  const fields = "title,year,venue,authors,publicationVenue,publicationTypes,journal,externalIds,citationStyles";
  let s2: S2Meta | null = null;
  let complete = true;
  // A miss (404) is an answer; an error (rate limit, offline) is not.
  const ask = <T>(url: string) =>
    getJson<T>(url).catch(() => {
      complete = false;
      return null;
    });
  if (arxiv) s2 = await ask<S2Meta>(`${base}/arXiv:${arxiv.replace(/v\d+$/, "")}?fields=${fields}`);
  if (!s2 && doi) s2 = await ask<S2Meta>(`${base}/DOI:${encodeURIComponent(doi)}?fields=${fields}`);
  if (!s2 && ids.pmcid) s2 = await ask<S2Meta>(`${base}/PMCID:${ids.pmcid.replace(/^PMC/i, "")}?fields=${fields}`);
  if (!s2 && !isPlaceholderTitle(paper.title, paper.fileName)) {
    const r = await ask<{ data?: S2Meta[] }>(`${base}/search/match?query=${encodeURIComponent(paper.title)}&fields=${fields}`);
    const p = r?.data?.[0];
    if (p?.title && sameTitle(p.title, paper.title)) s2 = p;
  }
  const s2doi = s2?.externalIds?.DOI;
  if (!doi && s2doi && !/^10\.48550\//i.test(s2doi)) doi = s2doi; // arXiv's own DOI adds nothing

  // Published-version entries: DBLP (exact proceedings data for CS venues) and the DOI registry.
  const dblpKey = s2?.externalIds?.DBLP;
  const dblpRaw = dblpKey && !/^journals\/corr\//i.test(dblpKey) ? await safe(text(`https://dblp.org/rec/${dblpKey}.bib?param=1`, "text/plain")) : null;
  const doiRaw = doi ? await safe(text(`https://doi.org/${encodeURI(doi)}`, "application/x-bibtex; charset=utf-8")) : null;
  const arxivRaw = arxiv ? await safe(text(`https://arxiv.org/bibtex/${arxiv.replace(/v\d+$/, "")}`, "text/plain")) : null;
  const s2Raw = s2?.citationStyles?.bibtex?.trim().startsWith("@") ? s2.citationStyles.bibtex : null;

  const dblp = dblpRaw ? parseBibtex(dblpRaw) : null;
  const reg = doiRaw ? parseBibtex(doiRaw) : null;
  const ax = arxivRaw ? parseBibtex(arxivRaw) : null;
  const published = [dblp, reg].find(
    (b): b is NonNullable<typeof b> =>
      !!b && (CONF_TYPES.has(b.type) || (b.type === "article" && !!b.fields.journal && !isArxivVenue(b.fields.journal))),
  );

  // Which kind of paper is it?
  let kind: BibKind;
  let venue: string | null = null;
  let volume: string | null = null;
  let number: string | null = null;
  let pages: string | null = null;
  const pv = s2?.publicationVenue;
  const s2Types = s2?.publicationTypes ?? [];
  if (published) {
    kind = CONF_TYPES.has(published.type) ? "conference" : "journal";
    venue = published.fields.booktitle ?? published.fields.journal ?? null;
    ({ volume = null, number = null, pages = null } = published.fields);
  } else if (pv?.name && !isArxivVenue(pv.name) && (pv.type === "conference" || pv.type === "journal")) {
    kind = pv.type === "conference" ? "conference" : "journal";
    venue = pv.name;
  } else if (s2?.venue && !isArxivVenue(s2.venue) && s2Types.includes("Conference")) {
    kind = "conference";
    venue = s2.venue;
  } else if (s2?.venue && !isArxivVenue(s2.venue) && s2Types.includes("JournalArticle") && !isArxivVenue(s2.journal?.name)) {
    kind = "journal";
    venue = s2.venue;
  } else if (/openreview\.net/i.test(paper.source ?? "")) kind = "openreview";
  else if (arxiv) kind = "arxiv";
  else kind = "web";
  if (kind === "journal" && !published) {
    volume = s2?.journal?.volume ?? null;
    pages = s2?.journal?.pages ?? null;
  }

  const src = published ?? reg ?? ax;
  const authors =
    splitAuthors(published?.fields.author ?? reg?.fields.author ?? ax?.fields.author).length > 0
      ? splitAuthors(published?.fields.author ?? reg?.fields.author ?? ax?.fields.author)
      : (s2?.authors ?? []).map((a) => a.name).filter(Boolean).length
        ? (s2?.authors ?? []).map((a) => a.name)
        : (paper.authors ?? "").split(/\s*[;,]\s*/).filter((a) => a && !/외\s*\d+명/.test(a));
  // The paper's real title — not a name you gave it in the library (that may be a Korean note).
  const title = (src?.fields.title ?? s2?.title ?? paper.title).replace(/[{}]/g, "");
  // DBLP keys end with the publication year ("conf/iclr/HuSWALWWC22" → 2022): Semantic Scholar often
  // gives the arXiv year instead for papers that appeared at a conference later.
  const keyYear = /^(?:conf|journals)\/.*?(\d{2})[a-z]?$/.exec(dblpKey ?? "")?.[1];
  const dblpYear = keyYear ? (Number(keyYear) >= 50 ? 1900 : 2000) + Number(keyYear) : null;
  const year =
    kind === "arxiv"
      ? (arxivYear(arxiv) ?? s2?.year ?? paper.year ?? null)
      : (published?.fields.year ?? dblpYear ?? s2?.year ?? reg?.fields.year ?? paper.year ?? null);

  const bibtex = styleBibtex({
    kind,
    title,
    authors,
    year,
    venue,
    volume,
    number,
    pages,
    arxivId: arxiv,
    url: kind === "web" && paper.source && !/^https?:\/\/(?:localhost|127\.|\[::1\])/i.test(paper.source) ? paper.source : null,
    key: paper.citeKey ?? null,
  });
  const originalRaw = dblpRaw ?? doiRaw ?? arxivRaw ?? s2Raw;
  const source: BibtexResult["source"] = dblpRaw ? "dblp" : doiRaw ? "doi" : arxivRaw ? "arxiv" : s2 ? "semanticscholar" : "metadata";
  // With the publisher's own entry the venue is known even if Semantic Scholar was unreachable.
  return { bibtex, original: originalRaw ? formatBibtex(originalRaw) : null, source, kind, doi, complete: complete || !!published };
}
