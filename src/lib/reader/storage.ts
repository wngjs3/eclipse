import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile, rename } from "node:fs/promises";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { arxivIdOf } from "./paperTitle";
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
/**
 * The library lives outside the app folder (default: ~/Eclipse), so deleting, re-cloning or
 * updating the app never touches your papers. ECLIPSE_LIBRARY_DIR overrides it.
 */
export const LIBRARY_ROOT = path.resolve(
  /*turbopackIgnore: true*/ process.env.ECLIPSE_LIBRARY_DIR ?? path.join(/*turbopackIgnore: true*/ os.homedir(), "Eclipse"),
);

/** Older versions kept the library inside the app folder (`.eclipse`); copy it over once. */
function migrateLegacyLibrary() {
  if (process.env.ECLIPSE_LIBRARY_DIR) return;
  const legacy = path.join(/*turbopackIgnore: true*/ process.cwd(), ".eclipse");
  try {
    if (!existsSync(path.join(legacy, "library.json")) || existsSync(path.join(LIBRARY_ROOT, "library.json"))) return;
    mkdirSync(LIBRARY_ROOT, { recursive: true });
    cpSync(legacy, LIBRARY_ROOT, { recursive: true, errorOnExist: false, force: false });
    writeFileSync(
      path.join(legacy, "MOVED.txt"),
      `이 폴더의 논문과 기록은 ${LIBRARY_ROOT} 로 복사되었고, 이제 그곳을 사용합니다.\n확인한 뒤에는 이 .eclipse 폴더를 지워도 됩니다.\n`,
    );
    console.log(`[Eclipse] library copied from ${legacy} to ${LIBRARY_ROOT}`);
  } catch (e) {
    console.error(`[Eclipse] could not copy the old library (${legacy}):`, e);
  }
}
migrateLegacyLibrary();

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

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const arxivBase = (id: string | null) => id?.replace(/v\d+$/, "") ?? null;

/** A paper already in the library that is this PDF: same file bytes, or the same arXiv paper. */
export async function findDuplicate(pdf: Buffer, fileName: string, source: string | null): Promise<PaperMeta | null> {
  const hash = sha256(pdf);
  const papers = await readJson<PaperMeta[]>(libraryFile(), []);
  const arxiv = arxivBase(arxivIdOf(source, fileName));
  const byArxiv = arxiv ? papers.find((p) => arxivBase(arxivIdOf(p.source, p.fileName)) === arxiv) : undefined;
  if (byArxiv) return byArxiv;
  for (const p of papers) {
    if (!p.sha256) {
      // Papers added before fingerprints existed: hash them once.
      const bytes = await readFile(path.join(paperDir(p.id), "paper.pdf")).catch(() => null);
      if (!bytes) continue;
      p.sha256 = sha256(bytes);
      await updatePaper(p.id, { sha256: p.sha256 });
    }
    if (p.sha256 === hash) return p;
  }
  return null;
}

export async function addPaper(pdf: Buffer, fileName: string, source: string | null): Promise<PaperMeta> {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-")
    throw new Error("PDF 파일이 아니에요 (로그인·보안 확인 웹페이지가 대신 받아졌을 수 있어요). 브라우저에서 PDF를 내려받아 끌어다 놓아 주세요.");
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
    sha256: sha256(pdf),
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

// ---------- library folders ----------

/** Normalises a folder path ("A / B/" → "A/B"); null for the library root. */
export function cleanFolder(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const parts = v
    .split("/")
    .map((s) => s.trim().replace(/[\u0000-\u001f]/g, "").slice(0, 60))
    .filter(Boolean)
    .slice(0, 6);
  return parts.length ? parts.join("/") : null;
}

const foldersFile = () => path.join(LIBRARY_ROOT, "folders.json");

export async function listFolders(): Promise<string[]> {
  const saved = await readJson<string[]>(foldersFile(), []);
  const used = (await readJson<PaperMeta[]>(libraryFile(), [])).map((p) => p.folder).filter((f): f is string => !!f);
  const all = new Set<string>();
  for (const f of [...saved, ...used]) {
    const parts = f.split("/");
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join("/"));
  }
  return [...all].sort((a, b) => a.localeCompare(b));
}

const within = (f: string | null | undefined, root: string) => !!f && (f === root || f.startsWith(`${root}/`));

/** create / rename (also moves papers and subfolders) / delete (papers go to the parent folder). */
export async function changeFolder(action: "create" | "rename" | "delete", from: string, to?: string | null): Promise<string[]> {
  return withLibraryLock(async () => {
    const folders = await listFolders();
    const papers = await readJson<PaperMeta[]>(libraryFile(), []);
    let next = folders;
    if (action === "create") {
      next = [...folders, from];
    } else if (action === "rename" && to) {
      if (within(to, from)) throw new Error("cannot move a folder into itself");
      const swap = (f: string) => (within(f, from) ? to + f.slice(from.length) : f);
      next = folders.map(swap);
      for (const p of papers) if (within(p.folder, from)) p.folder = swap(p.folder!);
    } else if (action === "delete") {
      const parent = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : null;
      next = folders.filter((f) => !within(f, from));
      for (const p of papers) if (within(p.folder, from)) p.folder = parent;
    }
    await writeJson(foldersFile(), [...new Set(next)]);
    await writeJson(libraryFile(), papers);
    return listFolders();
  });
}

/** Small per-paper JSON documents (highlights, references, keywords, tl;dr, …). */
export const PAPER_DOCS = ["highlights", "references", "keywords", "tldr", "refsummaries", "autohl", "note", "drawings", "related", "chats", "bibtex"] as const;
export type PaperDoc = (typeof PAPER_DOCS)[number];

export const readDoc = <T>(id: string, doc: PaperDoc, fallback: T) =>
  readJson<T>(path.join(paperDir(id), `${doc}.json`), fallback);
export const saveDoc = (id: string, doc: PaperDoc, value: unknown) =>
  writeJson(path.join(paperDir(id), `${doc}.json`), value);

/** App-wide JSON cache file (e.g. paper metadata lookups), outside any paper folder. */
export const readCache = <T>(name: string, fallback: T) => readJson<T>(path.join(LIBRARY_ROOT, `_${name}.json`), fallback);
export const saveCache = (name: string, value: unknown) => writeJson(path.join(LIBRARY_ROOT, `_${name}.json`), value);
