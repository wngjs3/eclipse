import "server-only";
import { idsFromSource } from "./citations";
import { getJson } from "./lookup";
import { arxivIdOf, isPlaceholderTitle, sameTitle } from "./paperTitle";
import type { PaperMeta } from "./types";

export interface BibtexResult {
  bibtex: string;
  /** Where the entry came from: the DOI registry (as doi2bib/bibtex.org use), arXiv, or Semantic Scholar. */
  source: "doi" | "arxiv" | "semanticscholar";
  doi: string | null;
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

interface S2Bib {
  title?: string;
  externalIds?: { DOI?: string; ArXiv?: string };
  citationStyles?: { bibtex?: string };
}

/**
 * The paper's BibTeX entry from its DOI (content negotiation at doi.org — the same source bibtex.org's
 * DOI import uses), else arXiv's own entry, else Semantic Scholar's. Null when none is found.
 */
export async function fetchBibtex(paper: PaperMeta, firstPage: string): Promise<BibtexResult | null> {
  const arxiv = arxivIdOf(paper.source, paper.fileName);
  const ids = idsFromSource(paper.source);
  let doi = paper.doi || ids.doi || doiInText(firstPage) || null;
  let s2: S2Bib | null = null;
  if (!doi) {
    // Ask Semantic Scholar for the DOI (published versions of arXiv papers, PubMed Central papers, titles).
    const base = "https://api.semanticscholar.org/graph/v1/paper";
    const fields = "title,externalIds,citationStyles";
    try {
      if (arxiv) s2 = await getJson<S2Bib>(`${base}/arXiv:${arxiv}?fields=${fields}`);
      else if (ids.pmcid) s2 = await getJson<S2Bib>(`${base}/PMCID:${ids.pmcid.replace(/^PMC/i, "")}?fields=${fields}`);
      else if (!isPlaceholderTitle(paper.title, paper.fileName)) {
        const r = await getJson<{ data?: S2Bib[] }>(`${base}/search/match?query=${encodeURIComponent(paper.title)}&fields=${fields}`);
        const p = r?.data?.[0];
        if (p?.title && sameTitle(p.title, paper.title)) s2 = p;
      }
    } catch {
      s2 = null;
    }
    const d = s2?.externalIds?.DOI;
    // arXiv's own DataCite DOI is fine too, but arXiv's entry below says the same thing.
    if (d && !/^10\.48550\//i.test(d)) doi = d;
  }
  if (doi) {
    try {
      const b = await text(`https://doi.org/${encodeURI(doi)}`, "application/x-bibtex; charset=utf-8");
      if (b) return { bibtex: formatBibtex(b), source: "doi", doi };
    } catch {
      // registry unreachable: fall through
    }
  }
  if (arxiv) {
    try {
      const b = await text(`https://arxiv.org/bibtex/${arxiv.replace(/v\d+$/, "")}`, "text/plain");
      if (b) return { bibtex: formatBibtex(b), source: "arxiv", doi };
    } catch {
      // fall through
    }
  }
  const sb = s2?.citationStyles?.bibtex;
  if (sb?.trim().startsWith("@")) return { bibtex: formatBibtex(sb), source: "semanticscholar", doi };
  return null;
}
