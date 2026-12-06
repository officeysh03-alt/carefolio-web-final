import { createHash } from "node:crypto";
import { lstat, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { launchBrowser } from "./browser-runtime.mjs";
import {
  evaluateReceipts,
  evaluationFields,
} from "../src/receipt-evaluation.ts";

const MAX_MANIFEST = 10 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const SETUP_TIMEOUT_MS = 30000;
const CLEANUP_TIMEOUT_MS = 5000;
const args = process.argv.slice(2);
const includeSamples = args.includes("--include-samples");
const files = args.filter((arg) => arg !== "--include-samples");
let browser;
let context;
let page;
let browserVersion = null;
let ocrInvocations = 0;
let pendingEnginePreparation = false;
const assetHashes = new Map();
const hashTasks = [];

class SetupFailure extends Error {}

class ImageFailure extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
async function bounded(action, milliseconds, timeoutError) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(action),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(timeoutError()), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function within(directory, target) {
  const relative = path.relative(directory, target);
  return (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}
function imageMime(bytes) {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  )
    return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "image/png";
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  return null;
}
async function readImage(directory, image) {
  if (
    path.posix.isAbsolute(image) ||
    path.win32.isAbsolute(image) ||
    /^[a-z][a-z0-9+.-]*:/i.test(image)
  )
    throw new ImageFailure("IMAGE_PATH_OUTSIDE_MANIFEST");
  const candidate = path.resolve(directory, image);
  if (!within(directory, candidate))
    throw new ImageFailure("IMAGE_PATH_OUTSIDE_MANIFEST");
  let actual;
  try {
    actual = await realpath(candidate);
  } catch {
    throw new ImageFailure("IMAGE_UNAVAILABLE");
  }
  if (!within(directory, actual))
    throw new ImageFailure("IMAGE_PATH_OUTSIDE_MANIFEST");
  let bytes;
  try {
    const info = await stat(actual);
    if (!info.isFile()) throw new ImageFailure("IMAGE_UNAVAILABLE");
    if (info.size > MAX_IMAGE) throw new ImageFailure("IMAGE_TOO_LARGE");
    bytes = await readFile(actual);
  } catch (error) {
    if (error instanceof ImageFailure) throw error;
    throw new ImageFailure("IMAGE_UNAVAILABLE");
  }
  if (bytes.byteLength > MAX_IMAGE) throw new ImageFailure("IMAGE_TOO_LARGE");
  const mime = imageMime(bytes);
  const expected = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  }[path.extname(actual).toLowerCase()];
  if (!mime || mime !== expected)
    throw new ImageFailure("IMAGE_TYPE_UNSUPPORTED");
  return `data:${mime};base64,${bytes.toString("base64")}`;
}
function localOrigin() {
  let url;
  try {
    url = new URL(process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082");
  } catch {
    throw new SetupFailure("로컬 OCR 서버 주소를 확인해 주세요.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new SetupFailure(
      "CAREFOLIO_TEST_URL은 localhost 또는 127.0.0.1의 로컬 서버 주소만 허용합니다.",
    );
  return url.origin;
}
function assetRole(pathname) {
  if (pathname.endsWith("/tesseract.min.js")) return "ocr-library";
  if (pathname.endsWith("/worker.min.js")) return "ocr-worker";
  if (pathname.endsWith("/kor.traineddata.gz")) return "language-kor";
  if (pathname.endsWith("/eng.traineddata.gz")) return "language-eng";
  if (/\/tesseract-core[^/]*\.wasm$/.test(pathname)) return "wasm-core";
  if (/\/tesseract-core[^/]*\.wasm\.js$/.test(pathname)) return "wasm-loader";
  return null;
}
async function prepareEngine(origin) {
  if (!browser) {
    try {
      browser = await launchBrowser();
      browserVersion = browser.version();
      context = await browser.newContext();
      await context.route("**/*", (route) => {
        const raw = route.request().url();
        let permitted = raw.startsWith("blob:") || raw.startsWith("data:");
        try {
          permitted ||= new URL(raw).origin === origin;
        } catch {
          /* Block malformed URLs. */
        }
        return permitted ? route.continue() : route.abort("blockedbyclient");
      });
      context.on("response", (response) => {
        const url = new URL(response.url());
        const role =
          url.origin === origin && response.ok()
            ? assetRole(url.pathname)
            : null;
        if (!role) return;
        hashTasks.push(
          response
            .body()
            .then((bytes) => {
              const sha256 = createHash("sha256").update(bytes).digest("hex");
              assetHashes.set(`${role}:${sha256}`, {
                role,
                sha256,
                bytes: bytes.byteLength,
              });
            })
            .catch(() => {}),
        );
      });
      page = await context.newPage();
      await page.goto(`${origin}/metadata.json`, { timeout: 15000 });
      await page.addScriptTag({ url: `${origin}/ocr/tesseract.min.js` });
    } catch {
      throw new SetupFailure(
        "로컬 OCR 엔진을 준비하지 못했습니다. 웹 빌드와 로컬 서버를 확인해 주세요. 평가 결과는 생성하지 않았습니다.",
      );
    }
  }
  try {
    await page.evaluate(async () => {
      if (!window.__carefolioImageWorker)
        window.__carefolioImageWorker = await window.Tesseract.createWorker(
          "kor+eng",
          1,
          {
            workerPath: "/ocr/worker.min.js",
            corePath: "/ocr",
            langPath: "/ocr/lang",
          },
        );
    });
  } catch {
    throw new SetupFailure(
      "로컬 OCR 언어·워커 자료를 준비하지 못했습니다. 평가 결과는 생성하지 않았습니다.",
    );
  }
}
async function ensureEngine(origin) {
  const operation = (async () => {
    pendingEnginePreparation = true;
    try {
      return await prepareEngine(origin);
    } finally {
      pendingEnginePreparation = false;
    }
  })();
  return bounded(
    () => operation,
    SETUP_TIMEOUT_MS,
    () =>
      new SetupFailure(
        "로컬 OCR 엔진 준비 시간 30초를 초과했습니다. 웹 빌드와 로컬 서버를 확인해 주세요. 평가 결과는 생성하지 않았습니다.",
      ),
  );
}
async function retireWorker() {
  if (page)
    await bounded(
      () =>
        page.evaluate(async () => {
          const worker = window.__carefolioImageWorker;
          window.__carefolioImageWorker = undefined;
          if (worker) await worker.terminate();
        }),
      CLEANUP_TIMEOUT_MS,
      () => new Error("OCR_WORKER_CLEANUP_TIMEOUT"),
    ).catch(() => {});
}

try {
  if (
    files.length !== 2 ||
    files.some((arg) => arg.startsWith("--")) ||
    args.filter((arg) => arg === "--include-samples").length > 1
  )
    throw new SetupFailure(
      "사용법: node --experimental-strip-types scripts/evaluate-receipt-images.mjs 입력.json 결과.json [--include-samples]",
    );
  const origin = localOrigin();
  const [inputPath, outputPath] = files.map((file) => path.resolve(file));
  if (inputPath === outputPath)
    throw new SetupFailure(
      "원본 평가 자료와 결과 경로를 다르게 지정해 주세요.",
    );
  try {
    await lstat(outputPath);
    throw new SetupFailure(
      "결과 파일이 이미 있습니다. 새 결과 경로를 지정해 주세요.",
    );
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const inputReal = await realpath(inputPath);
  if ((await stat(inputReal)).size > MAX_MANIFEST)
    throw new SetupFailure("평가 JSON은 10MiB 이하여야 합니다.");
  const inputBytes = await readFile(inputReal);
  if (inputBytes.byteLength > MAX_MANIFEST)
    throw new SetupFailure("평가 JSON은 10MiB 이하여야 합니다.");
  let manifest;
  try {
    manifest = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(inputBytes),
    );
  } catch {
    throw new SetupFailure(
      "평가 JSON은 올바른 UTF-8 JSON이어야 합니다. 원문은 출력하지 않았습니다.",
    );
  }
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.rows))
    throw new SetupFailure("평가 JSON은 version: 1과 rows 배열이 필요합니다.");
  if (
    manifest.rows.some(
      (row) =>
        !row ||
        typeof row.image !== "string" ||
        !row.image.trim() ||
        row.image.length > 4096 ||
        typeof row.id !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(row.id),
    )
  )
    throw new SetupFailure(
      "각 행에는 익명 영문·숫자 ID와 상대 이미지 경로가 필요합니다. 원문·파일명은 출력하지 않았습니다.",
    );
  const prepared = manifest.rows.map((row) => ({ ...row, recognizedText: "" }));
  let baseline;
  try {
    baseline = evaluateReceipts(prepared, { includeSamples });
  } catch {
    throw new SetupFailure(
      "평가 행의 입력 방법·정답 주석·ID 형식을 확인해 주세요. 원문·파일명은 출력하지 않았습니다.",
    );
  }
  if (!baseline.includedRows || (!includeSamples && !baseline.realRows))
    throw new SetupFailure(
      "실물 평가 행이 없습니다. 합성 예시는 기본 평가에서 제외되며 아직 실측 결과를 생성하지 않았습니다.",
    );
  if (!baseline.annotatedRows && !baseline.cer.transcriptionRows)
    throw new SetupFailure(
      "평가할 정답 주석 또는 수기 전사 원문이 없습니다. 결과는 생성하지 않았습니다.",
    );
  const included = prepared.filter(
    (row) => includeSamples || row.sample !== true,
  );
  const successful = [];
  const evaluated = [];
  const failures = [];
  const directory = path.dirname(inputReal);
  for (const row of included) {
    let uri;
    try {
      uri = await readImage(directory, row.image);
    } catch (error) {
      failures.push({
        id: row.id,
        code: error instanceof ImageFailure ? error.code : "IMAGE_UNAVAILABLE",
      });
      evaluated.push(row);
      continue;
    }
    await ensureEngine(origin);
    ocrInvocations++;
    try {
      const recognizedText = await page.evaluate(async (image) => {
        let timer;
        try {
          const result = await Promise.race([
            window.__carefolioImageWorker.recognize(image),
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("CAREFOLIO_OCR_TIMEOUT")),
                60000,
              );
            }),
          ]);
          return result?.data?.text ?? "";
        } finally {
          clearTimeout(timer);
        }
      }, uri);
      if (typeof recognizedText !== "string" || !recognizedText.trim())
        throw new ImageFailure("OCR_EMPTY");
      if (recognizedText.length > 30000)
        throw new ImageFailure("OCR_TEXT_TOO_LARGE");
      const value = { ...row, recognizedText };
      successful.push(value);
      evaluated.push(value);
    } catch (error) {
      failures.push({
        id: row.id,
        code:
          error instanceof ImageFailure
            ? error.code
            : error instanceof Error &&
                error.message.includes("CAREFOLIO_OCR_TIMEOUT")
              ? "OCR_TIMEOUT"
              : "OCR_FAILED",
      });
      evaluated.push(row);
      await retireWorker();
    }
  }
  const all = evaluateReceipts(evaluated, { includeSamples: true });
  const recognized = evaluateReceipts(successful, { includeSamples: true });
  const endToEndFields = Object.fromEntries(
    evaluationFields.map((field) => {
      const denominator = all.fields[field];
      const score = recognized.fields[field];
      return [
        field,
        {
          support: denominator.support,
          correct: score.correct,
          accuracy: denominator.support
            ? score.correct / denominator.support
            : null,
          absentSupport: denominator.absentSupport,
          absentCorrect: score.absentCorrect,
          absenceAccuracy: denominator.absentSupport
            ? score.absentCorrect / denominator.absentSupport
            : null,
          falseFilled: score.falseFilled,
          failedPopulatedSupport: denominator.support - score.support,
          failedAbsentSupport: denominator.absentSupport - score.absentSupport,
        },
      ];
    }),
  );
  await retireWorker();
  await Promise.allSettled(hashTasks);
  let declaredLibraryVersion = null;
  try {
    declaredLibraryVersion =
      JSON.parse(
        await readFile(new URL("../package.json", import.meta.url), "utf8"),
      ).dependencies?.["tesseract.js"] ?? null;
  } catch {}
  const summary = {
    evaluationType: "local-image-ocr-and-field-extraction",
    imageOcrExecuted: ocrInvocations > 0,
    ocrInvocations,
    sourceRows: baseline.sourceRows,
    excludedSampleRows: baseline.excludedSampleRows,
    attemptedRows: included.length,
    recognizedRows: successful.length,
    failedRows: failures.length,
    realRows: baseline.realRows,
    includedSampleRows: baseline.includedSampleRows,
    annotatedRows: all.annotatedRows,
    unannotatedRows: all.unannotatedRows,
    failures,
    endToEndFields,
    allAnnotatedFields: {
      support: all.allAnnotatedFields.support,
      correct: recognized.allAnnotatedFields.correct,
      accuracy: all.allAnnotatedFields.support
        ? recognized.allAnnotatedFields.correct / all.allAnnotatedFields.support
        : null,
    },
    endToEndCER: {
      ...all.cer,
      failureHypothesis: "empty text; failed rows count as deletions",
    },
    fieldExtractionConditional: {
      condition:
        "recognized non-empty OCR text only; excludes failed image/OCR rows",
      includedRows: successful.length,
      fields: recognized.fields,
      allAnnotatedFields: recognized.allAnnotatedFields,
      cer: recognized.cer,
    },
    engine: {
      name: "Tesseract.js",
      language: "kor+eng",
      browserVersion,
      declaredLibraryVersion,
      assetHashing: "observed local OCR responses only",
      assetSha256: [...assetHashes.values()].sort(
        (a, b) =>
          a.role.localeCompare(b.role) || a.sha256.localeCompare(b.sha256),
      ),
    },
    evaluatedAt: new Date().toISOString(),
  };
  await writeFile(outputPath, JSON.stringify(summary, null, 2), { flag: "wx" });
  console.log(
    `이미지 OCR 평가 집계를 새 JSON 파일에 저장했습니다. 처리 ${included.length}행 · 인식 ${successful.length}행 · 실패 ${failures.length}행.${includeSamples ? " 합성 예시 포함 모드이며 실물 인식률을 뜻하지 않습니다." : ""}`,
  );
  if (failures.length) process.exitCode = 2;
} catch (error) {
  console.error(
    error instanceof SetupFailure
      ? error.message
      : "이미지 평가를 완료하지 못했습니다. 원문·파일명은 출력하지 않았습니다.",
  );
  process.exitCode = 1;
} finally {
  try {
    await bounded(
      async () => {
        await retireWorker();
        if (context) await context.close().catch(() => {});
        if (browser) await browser.close().catch(() => {});
      },
      CLEANUP_TIMEOUT_MS,
      () => new Error("OCR_RUNTIME_CLEANUP_TIMEOUT"),
    );
  } catch {
    // Do not leave the CLI alive on a broken browser transport. Playwright's
    // process-exit cleanup closes the owned browser process and its pipes.
    console.error(
      "로컬 OCR 브라우저 정리 시간을 초과해 평가 도구를 종료합니다.",
    );
    process.exit(1);
  }
  // A timed-out browser launch may not have returned a Browser handle yet.
  // Exit cleanup also covers that in-flight launch rather than allowing it to
  // finish and continue preparing an engine after this CLI has reported failure.
  if (pendingEnginePreparation) process.exit(process.exitCode || 1);
}
