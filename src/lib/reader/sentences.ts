/**
 * Splits a page's extracted text into sentences — the units page translation works in.
 * Shared by the server (numbered prompt) and the client (how many parts to translate in parallel).
 * Short title-like lines (headings) stay on their own.
 */
export function pageSentences(page: string): string[] {
  const lines = page
    .replace(/([a-z])-\n([a-z])/g, "$1$2")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const blocks: string[] = [];
  let cur = "";
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    // A running header ("CHI '26, April 13–17, 2026, …, Kimin Lee") is the first line, and a footer is
    // a bare page number ("2", "2/14") on the last line; kept apart so they don't merge into the body.
    const header =
      k === 0 &&
      lines.length > 3 &&
      (!/[.!?:;]$/.test(line) || /https?:\/\/|www\./i.test(line)) &&
      /\d/.test(line) &&
      !/^(fig(ure)?|table|tab|algorithm)\.?\s*\d/i.test(line) &&
      line.length < 200;
    const footer = k === lines.length - 1 && /^[\divxlc]{1,4}(\s*\/\s*\d{1,4})?$/i.test(line);
    const edge = header || footer;
    if (edge) {
      if (cur) blocks.push(cur);
      blocks.push(line);
      cur = "";
      continue;
    }
    const heading =
      line.length < 70 &&
      !/[.!?:;,]$/.test(line) &&
      line.split(/\s+/).length <= 8 &&
      /^(\d+(\.\d+)*\.?\s+[A-Z]|[A-Z][A-Za-z-]+(\s+[A-Z][A-Za-z-]+){0,6}$)/.test(line);
    if (heading) {
      if (cur) blocks.push(cur);
      blocks.push(line);
      cur = "";
    } else cur = cur ? `${cur} ${line}` : line;
  }
  if (cur) blocks.push(cur);
  return blocks
    .flatMap((b) => b.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z0-9(["“])/))
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

/** Splits n sentences into `parts` contiguous ranges [start, end) of about the same size. */
export function partRange(n: number, parts: number, part: number): [number, number] {
  const size = Math.ceil(n / parts);
  return [Math.min(n, part * size), Math.min(n, (part + 1) * size)];
}

/** How many parallel parts a page of n sentences is translated in. */
export const partsFor = (n: number) => Math.max(1, Math.min(4, Math.ceil(n / 14)));
