import type { PDFPageProxy } from "pdfjs-dist";
import { recoverPdfProductText } from "./pdf-product-text.web";

type PdfLibrary = typeof import("pdfjs-dist");
type ReadImage = (
  uri: string,
  progress: (value: number) => void,
  options: { signal?: AbortSignal },
) => Promise<string | undefined>;
let libraryPromise: Promise<PdfLibrary> | undefined;

function loadLibrary() {
  if (libraryPromise) return libraryPromise;
  libraryPromise = new Promise<PdfLibrary>((resolve, reject) => {
    const script = document.createElement("script");
    const timer = setTimeout(fail, 60000);
    function fail() {
      clearTimeout(timer);
      script.remove();
      reject(
        new Error(
          "PDF 읽기 도구를 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.",
        ),
      );
    }
    script.type = "module";
    script.src = "/pdfjs/pdf.min.mjs";
    script.onerror = fail;
    script.onload = () => {
      const lib = (window as Window & { pdfjsLib?: PdfLibrary }).pdfjsLib;
      if (!lib?.getDocument) return fail();
      clearTimeout(timer);
      lib.GlobalWorkerOptions.workerSrc = new URL(
        "/pdfjs/pdf.worker.min.mjs",
        location.href,
      ).href;
      resolve(lib);
    };
    document.head.appendChild(script);
  }).catch((error) => {
    libraryPromise = undefined;
    throw error;
  });
  return libraryPromise;
}

/** Group text by visible row, including labels and values in separate PDF columns. */
async function extractPageText(page: PDFPageProxy) {
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const pieces = items
    .flatMap((item) => {
      if (!("str" in item) || !item.str.trim()) return [];
      const [x, y] = viewport.convertToViewportPoint(
        item.transform[4],
        item.transform[5],
      );
      return [
        {
          x,
          y,
          text: item.str,
          width: item.width,
          height: Math.max(1, item.height),
        },
      ];
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: (typeof pieces)[] = [];
  for (const item of pieces) {
    const row = rows[rows.length - 1];
    if (
      row &&
      Math.abs(row[0].y - item.y) <
        Math.max(1, Math.min(row[0].height, item.height) * 0.4)
    )
      row.push(item);
    else rows.push([item]);
  }
  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      return row
        .map((item, i) => {
          const previous = row[i - 1];
          const gap = previous && item.x - previous.x - previous.width;
          return (gap > item.height * 0.13 ? " " : "") + item.text;
        })
        .join("")
        .trim();
    })
    .join("\n");
}

async function rasterize(page: PDFPageProxy, signal: AbortSignal) {
  signal.throwIfAborted();
  const original = page.getViewport({ scale: 1 });
  const scale = Math.min(
    300 / 72,
    Math.sqrt(10_000_000 / (original.width * original.height)),
    8192 / Math.max(original.width, original.height),
  );
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const render = page.render({ canvas, viewport, background: "#fff" });
  const cancel = () => render.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await render.promise;
    return { canvas, viewport };
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function readReceiptPdf(
  uri: string,
  progress: (value: number) => void,
  signal: AbortSignal | undefined,
  readImage: ReadImage,
) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const deadline = setTimeout(
    () =>
      controller.abort(
        new Error(
          "PDF 인식 시간이 길어 중단했어요. 필요한 페이지만 선택하거나 직접 입력해 주세요.",
        ),
      ),
    240000,
  );
  let task: ReturnType<PdfLibrary["getDocument"]> | undefined;
  const destroy = () => {
    void task?.destroy().catch(() => {});
  };
  controller.signal.addEventListener("abort", destroy, { once: true });
  try {
    controller.signal.throwIfAborted();
    progress(0);
    const lib = await loadLibrary();
    controller.signal.throwIfAborted();
    const data = await (
      await fetch(uri, { signal: controller.signal })
    ).arrayBuffer();
    controller.signal.throwIfAborted();
    const base = new URL("/pdfjs/", location.href).href;
    task = lib.getDocument({
      data,
      cMapUrl: base + "cmaps/",
      standardFontDataUrl: base + "standard_fonts/",
      wasmUrl: base + "wasm/",
      iccUrl: base + "iccs/",
      verbosity: 0,
    });
    const doc = await task.promise;
    const pages: string[] = [];
    let length = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      controller.signal.throwIfAborted();
      const page = await doc.getPage(i);
      const embedded = await extractPageText(page);
      let text = embedded;
      // A scan may have a selectable print header or footer but no receipt text.
      const body = embedded
        .split("\n")
        .filter((line) => !/https?:\/\//i.test(line))
        .join("\n");
      if (
        !/(?:거래일|주문일|주문\s*날짜|구매일|결제|합계|금액|상품명|제품명|amount|total|order\s*date|price|product)/i.test(
          body,
        ) ||
        !/\d/.test(body)
      ) {
        const { canvas, viewport } = await rasterize(page, controller.signal);
        try {
          const image = canvas.toDataURL("image/png");
          text =
            (
              await readImage(
                image,
                (part) =>
                  progress(
                    Math.round(((i - 1 + part / 100) * 100) / doc.numPages),
                  ),
                { signal: controller.signal },
              )
            )?.trim() || embedded;
          controller.signal.throwIfAborted();
          text = await recoverPdfProductText(
            page,
            canvas,
            viewport,
            text,
            lib.OPS,
          );
        } finally {
          canvas.width = canvas.height = 0;
        }
      }
      pages.push(text);
      length += text.length + 1;
      if (length - 1 > 30000)
        throw new Error(
          "영수증 원문은 30,000자까지 읽을 수 있어요. 해당 기기의 영수증 페이지만 선택해 주세요.",
        );
      progress(Math.round((i * 100) / doc.numPages));
      page.cleanup();
    }
    return pages.join("\n").trim();
  } catch (error) {
    controller.signal.throwIfAborted();
    if (error instanceof Error && error.name === "PasswordException")
      throw new Error(
        "암호가 설정된 PDF예요. 잠금을 해제한 사본을 선택해 주세요.",
      );
    if (error instanceof Error && error.name === "InvalidPDFException")
      throw new Error(
        "손상되었거나 읽을 수 없는 PDF예요. 원본 파일을 다시 선택해 주세요.",
      );
    throw error;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", destroy);
    await task?.destroy().catch(() => {});
  }
}
