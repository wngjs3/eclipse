// Copies the pdf.js worker into public/ so Eclipse can load it at /pdfjs/pdf.worker.min.mjs.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const src = path.join(path.dirname(require.resolve("pdfjs-dist/package.json")), "build", "pdf.worker.min.mjs");
const dest = path.join(process.cwd(), "public", "pdfjs", "pdf.worker.min.mjs");
mkdirSync(path.dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log(`copied pdf.js worker -> ${path.relative(process.cwd(), dest)}`);
