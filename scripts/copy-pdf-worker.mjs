// Copies the pdf.js worker into public/ so Eclipse can load it at /pdfjs/pdf.worker.min.mjs.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
let pkg;
try {
  pkg = require.resolve("pdfjs-dist/package.json");
} catch {
  // e.g. `npm link` before `npm install`: the `eclipse` command installs and copies later.
  console.log("pdfjs-dist is not installed yet; skipping the pdf.js worker copy");
  process.exit(0);
}
const src = path.join(path.dirname(pkg), "build", "pdf.worker.min.mjs");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dest = path.join(root, "public", "pdfjs", "pdf.worker.min.mjs");
mkdirSync(path.dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log(`copied pdf.js worker -> ${path.relative(root, dest)}`);
