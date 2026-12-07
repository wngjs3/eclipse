"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { parseAligned } from "./alignment";
import { buildBlocks, eraseSource, measureGrow, pageText, type Block } from "./TranslatedPage";

const FONT = `"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", sans-serif`;

/** Markdown/LaTeX in a translated sentence → plain text for drawing. */
function plain(t: string): string {
  return t
    .replace(/\$\$([\s\S]*?)\$\$/g, "$1")
    .replace(/\$([^$\n]+)\$/g, "$1")
    .replace(/\\(mathrm|text|mathbf|mathit|operatorname)\{([^}]*)\}/g, "$2")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Word-wraps `text` to `width` (breaking over-long words by character). */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const tryLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(tryLine).width <= width) {
      line = tryLine;
      continue;
    }
    if (line) lines.push(line);
    if (ctx.measureText(word).width <= width) {
      line = word;
      continue;
    }
    line = "";
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > width && line) {
        lines.push(line);
        line = ch;
      } else line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws a block's translation into its box, shrinking the font until it fits (like the on-screen page). */
function drawBlock(ctx: CanvasRenderingContext2D, b: Block, grow: number, W: number, H: number) {
  const x = b.box.x * W;
  const y = b.box.y * H;
  const w = b.box.w * W;
  const h = (b.box.h + grow) * H + 0.003 * H;
  const text = plain(b.text);
  const lh = b.heading ? 1.25 : 1.32;
  let size = Math.max(5, Math.min(40 * (H / 1000), b.fontH * H * (b.heading ? 0.98 : 0.93)));
  let lines: string[] = [];
  for (let i = 0; i < 60; i++) {
    ctx.font = `${b.heading ? 700 : 400} ${size}px ${FONT}`;
    lines = wrap(ctx, text, w);
    if (lines.length * size * lh <= h || size < 4) break;
    size *= 0.95;
  }
  ctx.fillStyle = "#1a1a1a";
  ctx.textBaseline = "top";
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * size * lh + size * (lh - 1) * 0.5));
}

/** The translated version of a page as an image canvas (original page with the source text replaced). */
export async function renderTranslatedCanvas(pdf: PDFDocumentProxy, pageNumber: number, translation: string, scale = 2): Promise<HTMLCanvasElement | null> {
  const segs = parseAligned(translation);
  if (!segs?.length) return null;
  const page = await pdf.getPage(pageNumber);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  await page.render({ canvas, viewport: vp }).promise;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const text = await pageText(pdf, pageNumber);
  const blocks = buildBlocks(text, segs);
  const pristine = document.createElement("canvas");
  pristine.width = canvas.width;
  pristine.height = canvas.height;
  pristine.getContext("2d")!.drawImage(canvas, 0, 0);
  const grow = measureGrow(blocks, pristine);
  eraseSource(ctx, blocks, text, canvas.width, canvas.height);
  if (document.fonts?.ready) await document.fonts.ready;
  for (const b of blocks) drawBlock(ctx, b, grow[b.key] ?? 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * The paper as a PDF; with translations, each translated page follows its original page.
 * Returns the PDF bytes and how many translated pages were included.
 */
export async function buildPdf(
  pdfUrl: string,
  pdf: PDFDocumentProxy,
  translations: Record<string, string>,
  includeTranslation: boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<{ bytes: Uint8Array; translated: number }> {
  const original = new Uint8Array(await (await fetch(pdfUrl)).arrayBuffer());
  if (!includeTranslation) return { bytes: original, translated: 0 };
  const { PDFDocument } = await import("pdf-lib");
  const src = await PDFDocument.load(original, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const n = src.getPageCount();
  let translated = 0;
  // One copy for all pages, so shared fonts and images are stored once.
  const copiedPages = await out.copyPages(src, src.getPageIndices());
  for (let i = 0; i < n; i++) {
    const copied = copiedPages[i];
    out.addPage(copied);
    const t = translations[String(i + 1)];
    const canvas = t ? await renderTranslatedCanvas(pdf, i + 1, t, 2) : null;
    if (canvas) {
      const jpg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
      if (jpg) {
        const img = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
        const { width, height } = copied.getSize();
        out.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
        translated++;
      }
    }
    onProgress?.(i + 1, n);
  }
  return { bytes: await out.save(), translated };
}

export function saveBytes(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Opens the browser's print dialog for a PDF (hidden iframe, so the reader stays as it is). */
export function printBytes(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.src = url;
  frame.onload = () => {
    setTimeout(() => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        window.open(url, "_blank");
      }
    }, 300);
  };
  document.body.appendChild(frame);
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 120_000);
}
