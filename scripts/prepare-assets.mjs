import { mkdir, copyFile, writeFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import path from "node:path";
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const target = path.join(root, "public", "ocr");
await mkdir(path.join(target, "lang"), { recursive: true });
const tess = path.dirname(require.resolve("tesseract.js/package.json"));
const core = path.dirname(
  createRequire(path.join(tess, "package.json")).resolve(
    "tesseract.js-core/package.json",
  ),
);
await Promise.all(
  [
    "tesseract.min.js",
    "worker.min.js",
    "tesseract.min.js.LICENSE.txt",
    "worker.min.js.LICENSE.txt",
  ].map((n) => copyFile(path.join(tess, "dist", n), path.join(target, n))),
);
for (const n of await readdir(core))
  if (/\.wasm(?:\.js)?$/.test(n))
    await copyFile(path.join(core, n), path.join(target, n));
async function download(url, dest, sha256) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Asset download failed ${res.status}: ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (sha256 && createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw new Error(`Asset checksum mismatch: ${path.basename(dest)}`);
  await writeFile(dest, bytes);
  console.log("Prepared", path.basename(dest));
}
await Promise.all(
  Object.entries({
    kor: "78c21276ab14c9bb734d83be1055d9fe5469a4e7e977c51ad385be5737e61126",
    eng: "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91",
  }).map(([lang, hash]) =>
    download(
      `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}@1.0.0/4.0.0_best_int/${lang}.traineddata.gz`,
      path.join(target, "lang", `${lang}.traineddata.gz`),
      hash,
    ),
  ),
);
await mkdir(path.join(root, "public", "fonts"), { recursive: true });
await download(
  "https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/woff2/PretendardVariable.woff2",
  path.join(root, "public", "fonts", "PretendardVariable.woff2"),
  "9599f12fd42fc0bce1cd50b47a0c022e108d7aa64dd0d1bb0ed44f3282d900b4",
);
await download(
  "https://raw.githubusercontent.com/orioncactus/pretendard/0189074fdad117a5e360aad00a59b47225429c31/LICENSE",
  path.join(root, "public", "fonts", "LICENSE.txt"),
);
