import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
const dist = path.resolve(import.meta.dirname, "..", "dist");
const index = path.join(dist, "index.html");
let html = await readFile(index, "utf8");
html = html
  .replace('<html lang="en">', '<html lang="ko">')
  .replace(
    "</head>",
    '<meta name="theme-color" content="#3973EE"/><link rel="icon" href="/icon.svg" type="image/svg+xml"/><link rel="manifest" href="/manifest.webmanifest"/></head>',
  );
await writeFile(index, html);
console.log("Finalized Korean page metadata and install manifest.");
