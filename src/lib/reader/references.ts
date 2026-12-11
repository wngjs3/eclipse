import type { Reference, ReferenceList } from "./types";

/**
 * Pulls the reference list out of a paper's extracted page text.
 * Handles numeric styles ("[12] …", "12. …") and author–year lists.
 */
export function parseReferences(pages: string[]): ReferenceList {
  const full = pages.join("\n");
  const heading = /\n\s*(?:\d+\.?\s*)?(references|bibliography|reference list|works cited|참고\s*문헌)\s*\n/gi;
  let start = -1;
  for (let m = heading.exec(full); m; m = heading.exec(full)) start = m.index + m[0].length; // last match wins
  if (start < 0) return { style: "none", items: [] };
  let body = full.slice(start);
  const stop = /\n\s*(?:[A-Z]\.?\s+)?(appendix|appendices|supplementary material)\b/i.exec(body);
  if (stop && stop.index > 200) body = body.slice(0, stop.index);

  const numeric = splitNumeric(body);
  if (numeric.length >= 2) return { style: "numeric", items: numeric };
  const ay = splitAuthorYear(body);
  if (ay.length >= 2) return { style: "author-year", items: ay };
  return { style: "none", items: [] };
}

function clean(s: string) {
  return s
    .replace(/-\n(?=[a-z])/g, "") // hyphenated line breaks
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function splitNumeric(body: string): Reference[] {
  const items: Reference[] = [];
  // [12] Author … | 12. Author …  (at line starts)
  const re = /(?:^|\n)\s*(?:\[(\d{1,3})\]|(\d{1,3})\.)\s+(?=[A-ZÀ-ɏ'"“])/g;
  const marks: { label: string; at: number; end: number }[] = [];
  for (let m = re.exec(body); m; m = re.exec(body)) marks.push({ label: m[1] ?? m[2], at: m.index, end: m.index + m[0].length });
  // Keep a mostly increasing sequence starting at 1 (drops stray "3." inside entries).
  let expect = 1;
  const kept = marks.filter((mk) => {
    const n = Number(mk.label);
    if (n === expect || (n > expect && n <= expect + 2)) {
      expect = n + 1;
      return true;
    }
    return false;
  });
  for (let i = 0; i < kept.length; i++) {
    const text = clean(body.slice(kept[i].end, i + 1 < kept.length ? kept[i + 1].at : body.length));
    if (text.length > 15) items.push(enrich(kept[i].label, text));
  }
  return items;
}

function splitAuthorYear(body: string): Reference[] {
  // Entries usually start a line with "Surname, X." or "Surname X," and contain a year.
  const lines = body.split("\n");
  const entries: string[] = [];
  let cur = "";
  // "Smith, J." / "Smith J," / Springer's "Smith JA, Lee K (2019)" / "Scharoun Benson SM (2022)" (initials without periods).
  const startRe =
    /^[A-ZÀ-ɏ][\p{L}'\-]+(?:\s+[A-ZÀ-ɏ][\p{L}'\-]+)?,?\s+(?:[A-Z]\.|[A-Z][\p{L}'\-]+,|[A-Z]{1,3}(?=,\s*[A-ZÀ-ɏ]|\s+\((?:19|20)\d{2}|\s+(?:and|&)\s|,?\s+et\s+al))/u;
  for (const line of lines) {
    if (startRe.test(line.trim()) && /\b(19|20)\d{2}\b/.test(cur)) {
      entries.push(cur);
      cur = line;
    } else cur += `\n${line}`;
  }
  if (cur.trim()) entries.push(cur);
  return entries
    .map(clean)
    .filter((t) => t.length > 20 && /\b(19|20)\d{2}\b/.test(t))
    .map((t) => {
      const r = enrich("", t);
      return { ...r, label: [r.firstAuthor, r.year].filter(Boolean).join(" ") || t.slice(0, 20) };
    });
}

function enrich(label: string, text: string): Reference {
  const arxiv = /arxiv[:\s/]*(?:abs\/)?(\d{4}\.\d{4,5})(?:v\d+)?/i.exec(text) ?? /\b(\d{4}\.\d{4,5})(?:v\d+)?\b/.exec(text);
  const doi = /\b(10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;])/.exec(text);
  const url = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,;)]/.exec(text);
  const year = /\b((?:19|20)\d{2})[a-z]?\b/.exec(text);
  const firstAuthor = /^([A-ZÀ-ɏ][\p{L}'\-]+)/u.exec(text.replace(/^[A-Z]\.\s*(?:[A-Z]\.\s*)?/, ""));
  return {
    label,
    text,
    title: guessTitle(text),
    year: year ? year[1] : null,
    firstAuthor: firstAuthor ? firstAuthor[1] : null,
    arxivId: arxiv ? arxiv[1] : null,
    doi: doi ? doi[1] : null,
    url: url ? url[0] : null,
  };
}

/** Title heuristics: quoted title, else the sentence after the author list / year. */
function guessTitle(text: string): string | null {
  const quoted = /[“"]([^”"]{8,250})[”"]/.exec(text);
  if (quoted) return quoted[1].replace(/[,.]$/, "").trim();
  // "Authors. Title. Venue, year." or "Authors (2020). Title. Venue."
  const afterYear = /\((?:19|20)\d{2}[a-z]?\)\.?\s+([^.?!]{8,250}[.?!])/.exec(text);
  if (afterYear) return afterYear[1].replace(/[.]$/, "").trim();
  // Sentence breaks only after a full word ("Polosukhin." / "et al."), never after an initial ("A. Vaswani").
  const parts = text.split(/(?<=[\p{Ll})]{2})\.\s+(?=[\p{Lu}0-9“"])/u);
  const venue = /^(in\b|proc|proceedings|advances in|arxiv|preprint|journal|transactions|ieee|acm|springer|conference|workshop)/i;
  for (let i = 1; i < parts.length; i++) {
    // ACM style puts the year first: "Authors. 2022. Title. Venue."
    const p = parts[i].trim().replace(/^(?:19|20)\d{2}[a-z]?\.\s+/, "");
    if (p.length >= 8 && /\s/.test(p) && !venue.test(p)) return p.replace(/[.]$/, "");
  }
  return null;
}

/** Finds the reference numbers / author–year keys cited in a snippet like "[3, 5–7]" or "(Smith et al., 2020)". */
export function citationsIn(snippet: string): { numbers: string[]; authorYear: { author: string; year: string }[] } {
  const numbers = new Set<string>();
  for (const m of snippet.matchAll(/\[(\d{1,3}(?:\s*[,–\-]\s*\d{1,3})*)\]/g)) {
    for (const part of m[1].split(/\s*,\s*/)) {
      const range = /^(\d+)\s*[–\-]\s*(\d+)$/.exec(part);
      if (range) {
        const [a, b] = [Number(range[1]), Number(range[2])];
        if (b >= a && b - a <= 30) for (let n = a; n <= b; n++) numbers.add(String(n));
      } else if (/^\d+$/.test(part.trim())) numbers.add(part.trim());
    }
  }
  const authorYear: { author: string; year: string }[] = [];
  for (const m of snippet.matchAll(/([A-ZÀ-ɏ][\p{L}'\-]+)(?:\s+et\s+al\.?|\s+(?:and|&)\s+[A-Z][\p{L}'\-]+(?:\s+[A-Z][\p{L}'\-]+)?)?,?\s+\(?((?:19|20)\d{2})[a-z]?\)?/gu)) {
    authorYear.push({ author: m[1], year: m[2] });
  }
  return { numbers: [...numbers], authorYear };
}

export function matchReferences(list: Reference[], snippet: string): Reference[] {
  const { numbers, authorYear } = citationsIn(snippet);
  const out: Reference[] = [];
  for (const n of numbers) {
    const r = list.find((x) => x.label === n);
    if (r && !out.includes(r)) out.push(r);
  }
  for (const { author, year } of authorYear) {
    const r = list.find((x) => x.year === year && (x.firstAuthor === author || x.text.slice(0, 120).includes(author)));
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}
