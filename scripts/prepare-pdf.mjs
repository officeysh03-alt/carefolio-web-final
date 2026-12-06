import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

// Serve the locked version on our own origin. PDF.js loads a worker and may
// request fonts, CMaps or an image decoder depending on the document.
const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "node_modules", "pdfjs-dist");
const target = path.join(root, "public", "pdfjs");
await mkdir(target, { recursive: true });
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  await cp(path.join(source, "legacy/build", name), path.join(target, name));
}
for (const name of ["LICENSE", "cmaps", "standard_fonts", "wasm", "iccs"]) {
  await cp(path.join(source, name), path.join(target, name), {
    recursive: true,
  });
}
