import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import type { ChatMessage, ExplanationEntry, PaperMeta } from "./types";

/**
 * Papers live on local disk:
 *   <root>/library.json            list of PaperMeta
 *   <root>/<id>/paper.pdf
 *   <root>/<id>/text.json          page texts (extracted in the browser by pdf.js)
 *   <root>/<id>/summary.md
 *   <root>/<id>/chat.json
 *   <root>/<id>/explanations.json
 *   <root>/<id>/translations.json  { [page]: markdown }
 */
export const LIBRARY_ROOT = path.resolve(
  /*turbopackIgnore: true*/ process.env.ECLIPSE_LIBRARY_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), ".eclipse"),
);

const ID_RE = /^[a-f0-9-]{36}$/;

export function assertId(id: string): string {
  if (!ID_RE.test(id)) throw new Error("invalid paper id");
  return id;
}

function paperDir(id: string) {
  return path.join(LIBRARY_ROOT, assertId(id));
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(file: string, data: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2));
  await rename(tmp, file);
}

// Serialize library.json writes so concurrent requests don't clobber each other.
let queue: Promise<unknown> = Promise.resolve();
function withLibraryLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

const libraryFile = () => path.join(LIBRARY_ROOT, "library.json");

export async function listPapers(): Promise<PaperMeta[]> {
  const papers = await readJson<PaperMeta[]>(libraryFile(), []);
  return papers.sort((a, b) => (b.lastOpenedAt ?? b.addedAt).localeCompare(a.lastOpenedAt ?? a.addedAt));
}

export async function getPaper(id: string): Promise<PaperMeta | null> {
  assertId(id);
  return (await readJson<PaperMeta[]>(libraryFile(), [])).find((p) => p.id === id) ?? null;
}

export async function findBySource(source: string): Promise<PaperMeta | null> {
  const papers = await readJson<PaperMeta[]>(libraryFile(), []);
  return papers.find((p) => p.source === source) ?? null;
}

export async function addPaper(pdf: Buffer, fileName: string, source: string | null): Promise<PaperMeta> {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("Not a PDF file");
  const id = randomUUID();
  await mkdir(paperDir(id), { recursive: true });
  await writeFile(path.join(paperDir(id), "paper.pdf"), pdf);
  const meta: PaperMeta = {
    id,
    title: fileName.replace(/\.pdf$/i, ""),
    fileName,
    source,
    pages: 0,
    addedAt: new Date().toISOString(),
    lastOpenedAt: null,
    lastPage: 1,
    hasText: false,
  };
  await withLibraryLock(async () => {
    const papers = await readJson<PaperMeta[]>(libraryFile(), []);
    papers.push(meta);
    await writeJson(libraryFile(), papers);
  });
  return meta;
}

export async function updatePaper(id: string, patch: Partial<Omit<PaperMeta, "id">>): Promise<PaperMeta | null> {
  assertId(id);
  return withLibraryLock(async () => {
    const papers = await readJson<PaperMeta[]>(libraryFile(), []);
    const i = papers.findIndex((p) => p.id === id);
    if (i < 0) return null;
    papers[i] = { ...papers[i], ...patch, id };
    await writeJson(libraryFile(), papers);
    return papers[i];
  });
}

export async function deletePaper(id: string): Promise<boolean> {
  assertId(id);
  return withLibraryLock(async () => {
    const papers = await readJson<PaperMeta[]>(libraryFile(), []);
    const next = papers.filter((p) => p.id !== id);
    if (next.length === papers.length) return false;
    await writeJson(libraryFile(), next);
    await rm(paperDir(id), { recursive: true, force: true });
    return true;
  });
}

export async function readPdf(id: string): Promise<Buffer> {
  return readFile(path.join(paperDir(id), "paper.pdf"));
}

export async function savePageTexts(id: string, pages: string[]) {
  await writeJson(path.join(paperDir(id), "text.json"), pages);
}

export async function readPageTexts(id: string): Promise<string[]> {
  return readJson<string[]>(path.join(paperDir(id), "text.json"), []);
}

export async function readSummary(id: string): Promise<string | null> {
  try {
    return await readFile(path.join(paperDir(id), "summary.md"), "utf8");
  } catch {
    return null;
  }
}

export async function saveSummary(id: string, md: string) {
  await mkdir(paperDir(id), { recursive: true });
  await writeFile(path.join(paperDir(id), "summary.md"), md);
}

export const readChat = (id: string) => readJson<ChatMessage[]>(path.join(paperDir(id), "chat.json"), []);
export const saveChat = (id: string, msgs: ChatMessage[]) => writeJson(path.join(paperDir(id), "chat.json"), msgs);

export const readExplanations = (id: string) =>
  readJson<ExplanationEntry[]>(path.join(paperDir(id), "explanations.json"), []);
export const saveExplanations = (id: string, list: ExplanationEntry[]) =>
  writeJson(path.join(paperDir(id), "explanations.json"), list);

export const readTranslations = (id: string) =>
  readJson<Record<string, string>>(path.join(paperDir(id), "translations.json"), {});
export const saveTranslations = (id: string, t: Record<string, string>) =>
  writeJson(path.join(paperDir(id), "translations.json"), t);

/** Small per-paper JSON documents (highlights, references, keywords, tl;dr, …). */
export const PAPER_DOCS = ["highlights", "references", "keywords", "tldr", "refsummaries", "autohl", "note", "drawings"] as const;
export type PaperDoc = (typeof PAPER_DOCS)[number];

export const readDoc = <T>(id: string, doc: PaperDoc, fallback: T) =>
  readJson<T>(path.join(paperDir(id), `${doc}.json`), fallback);
export const saveDoc = (id: string, doc: PaperDoc, value: unknown) =>
  writeJson(path.join(paperDir(id), `${doc}.json`), value);

/** App-wide JSON cache file (e.g. paper metadata lookups), outside any paper folder. */
export const readCache = <T>(name: string, fallback: T) => readJson<T>(path.join(LIBRARY_ROOT, `_${name}.json`), fallback);
export const saveCache = (name: string, value: unknown) => writeJson(path.join(LIBRARY_ROOT, `_${name}.json`), value);
