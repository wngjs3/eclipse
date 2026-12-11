import "server-only";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { parseBibtex } from "./bibStyle";
import { fetchBibtex, type BibtexResult } from "./bibtex";
import { LIBRARY_ROOT, listPapers, readDoc, readPageTexts, saveDoc, updatePaper } from "./storage";
import type { PaperMeta } from "./types";

export type BibDoc = BibtexResult & { key: string; at: number; custom?: string | null };

const DAY = 24 * 3600_000;

/** The file LaTeX projects can point at: every paper in the library, kept up to date. */
export const LIBRARY_BIB = path.join(LIBRARY_ROOT, "library.bib");

/** What the client gets: the entry to copy (the reader's own edit wins) plus the styled and original ones. */
export const bibView = (d: BibDoc) => ({ ...d, styled: d.bibtex, bibtex: d.custom || d.bibtex, edited: !!d.custom });

const cacheKey = (p: Pick<PaperMeta, "doi" | "title" | "citeKey">) => `${p.doi ?? ""}|${p.title}|${p.citeKey ?? ""}`;

/** A citation key not used by another paper: smith2020deep, smith2020deepa, smith2020deepb, … */
async function uniqueKey(id: string, key: string) {
  const taken = new Set((await listPapers()).filter((p) => p.id !== id && p.citeKey).map((p) => p.citeKey!));
  if (!taken.has(key)) return key;
  for (const c of "abcdefghijklmnopqrstuvwxyz") if (!taken.has(key + c)) return key + c;
  return `${key}${id.slice(0, 4)}`;
}

/** A paper's BibTeX, cached on disk; looked up again when the DOI, title or key changed (or `refresh`). */
export async function loadBib(paper: PaperMeta, refresh = false): Promise<BibDoc> {
  const id = paper.id;
  const cached = await readDoc<BibDoc | null>(id, "bibtex", null);
  const fresh =
    !!cached &&
    cached.kind !== undefined && // written by an older version: rebuild in the current style
    cached.key === cacheKey(paper) &&
    // Lookups cut short by a rate limit are retried after 10 minutes; ones without the publisher's data after a day.
    (cached.complete === false
      ? Date.now() - cached.at < 10 * 60_000
      : cached.source === "dblp" || cached.source === "doi" || Date.now() - cached.at < DAY);
  if (cached && fresh && !refresh) return cached;

  const pages = await readPageTexts(id);
  const result = await fetchBibtex(paper, pages[0] ?? "");
  let { bibtex } = result;
  let citeKey = paper.citeKey;
  if (!citeKey) {
    // The first key is kept from then on, so \cite{…} in your papers never breaks.
    const made = parseBibtex(bibtex)?.key ?? "paper";
    citeKey = await uniqueKey(id, made);
    if (citeKey !== made) bibtex = bibtex.replace(`{${made},`, `{${citeKey},`);
  }
  const patch: Partial<PaperMeta> = {};
  if (citeKey !== paper.citeKey) patch.citeKey = citeKey;
  if (result.doi && result.doi !== paper.doi) patch.doi = result.doi;
  if (Object.keys(patch).length) await updatePaper(id, patch);
  const doc: BibDoc = { ...result, bibtex, key: cacheKey({ ...paper, ...patch }), at: Date.now(), custom: cached?.custom ?? null };
  await saveDoc(id, "bibtex", doc);
  return doc;
}

/** Save the reader's own version of an entry (or null to go back to the generated one). */
export async function saveCustomBib(paper: PaperMeta, text: string | null): Promise<BibDoc> {
  const doc = await loadBib(paper);
  if (text) {
    const parsed = parseBibtex(text);
    if (!parsed?.key || !Object.keys(parsed.fields).length)
      throw new Error("BibTeX 형식이 아니에요. @article{key, … } 모양인지 확인해 주세요.");
    if (parsed.key !== paper.citeKey) {
      // The key in your edit becomes the paper's citation key.
      await updatePaper(paper.id, { citeKey: parsed.key });
      doc.key = cacheKey({ ...paper, citeKey: parsed.key });
    }
    doc.custom = text;
  } else doc.custom = null;
  await saveDoc(paper.id, "bibtex", doc);
  return doc;
}

/** Entries for these papers (cached ones only unless `fetchMissing`), in library order. */
export async function bibEntries(papers: PaperMeta[], fetchMissing: boolean): Promise<{ entries: string[]; missing: number }> {
  const entries: string[] = [];
  let missing = 0;
  for (const p of papers) {
    let doc = await readDoc<BibDoc | null>(p.id, "bibtex", null);
    if ((!doc || doc.kind === undefined) && fetchMissing) doc = await loadBib(p).catch(() => null);
    if (doc && doc.kind !== undefined) entries.push(doc.custom || doc.bibtex);
    else missing++;
  }
  return { entries, missing };
}

/** Rewrites ~/Eclipse/library.bib from the entries looked up so far. */
export async function writeLibraryBib() {
  const papers = (await listPapers()).sort((a, b) => (a.citeKey ?? a.title).localeCompare(b.citeKey ?? b.title));
  const { entries } = await bibEntries(papers, false);
  const head = `% Eclipse library — ${entries.length} entries, updated ${new Date().toISOString().slice(0, 10)}\n% This file is rewritten automatically; edit entries in Eclipse (BibTeX 편집) instead.\n\n`;
  await writeFile(LIBRARY_BIB, head + entries.join("\n\n") + "\n", "utf8");
}
