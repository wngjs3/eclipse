// Copies pdf.js runtime files into public/pdfjs/ so Eclipse can serve them:
//   pdf.worker.min.mjs  the worker
//   wasm/               image decoders (JBIG2 / JPEG 2000 — scanned papers) and colour management
//   standard_fonts/     the 14 standard PDF fonts, for PDFs that don't embed them
//   cmaps/              character maps for CJK and other non-Latin text
//   iccs/               colour profiles
import { copyFileSync, cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let pkg;
try {
  pkg = require.resolve("pdfjs-dist/package.json");
} catch {
  // e.g. `npm link` before `npm install`: the `eclipse` command installs and copies later.
  console.log("pdfjs-dist is not installed yet; skipping the pdf.js file copy");
  process.exit(0);
}
const from = path.dirname(pkg);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const to = path.join(root, "public", "pdfjs");
mkdirSync(to, { recursive: true });
copyFileSync(path.join(from, "build", "pdf.worker.min.mjs"), path.join(to, "pdf.worker.min.mjs"));
for (const dir of ["wasm", "standard_fonts", "cmaps", "iccs"]) {
  cpSync(path.join(from, dir), path.join(to, dir), { recursive: true });
}
console.log(`copied pdf.js worker, wasm, fonts, cmaps -> ${path.relative(root, to)}`);
