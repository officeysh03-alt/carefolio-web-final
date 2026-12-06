import { readReceiptPdf } from "./receipt-pdf.web";
import { inspectPaperReceipt } from "./paper-receipt";

type ReadResult = { data: { text: string; tsv?: string; rotateRadians?: number; confidence?: number } };
type OcrWorker = {
  recognize(uri: string, options?: Record<string, unknown>, output?: Record<string, boolean>): Promise<ReadResult>;
  reinitialize(language: string): Promise<unknown>;
  terminate(): Promise<void>;
};
type TesseractAPI = {
  createWorker(
    lang: string,
    oem: number,
    options: Record<string, unknown>,
  ): Promise<OcrWorker>;
};
type OcrWindow = Window & typeof globalThis & { Tesseract?: TesseractAPI };

const STARTUP_IDLE_MS = 60000;
const STARTUP_TIMEOUT_MS = 180000;
const RECOGNITION_TIMEOUT_MS = 60000;
const startupTimeoutMessage =
  "문자 인식을 준비하는 시간이 길어 중단했어요. 사진을 보관하고 직접 입력해 주세요.";

/** Each request owns an isolated realm and raw workers before Tesseract is ready. */
export async function recognizeReceipt(
  uri: string,
  onProgress: (progress: number) => void,
  options: { signal?: AbortSignal; paperPhoto?: boolean } = {},
): Promise<string | undefined> {
  if (uri.startsWith("data:application/pdf;base64,"))
    return readReceiptPdf(uri, onProgress, options.signal, recognizeImage);
  return recognizeImage(uri, onProgress, options);
}

async function recognizeImage(
  uri: string,
  onProgress: (progress: number) => void,
  options: { signal?: AbortSignal; paperPhoto?: boolean },
): Promise<string | undefined> {
  const aborted = () =>
    new DOMException("문자 인식을 중단했어요.", "AbortError");
  if (options.signal?.aborted) throw aborted();
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.tabIndex = -1;
  frame.title = "영수증 문자 인식 처리";
  frame.setAttribute("aria-hidden", "true");
  // This controlled same-origin realm is a lifecycle boundary, not a security
  // boundary. Its local script needs same-origin workers and language assets.
  frame.sandbox.add("allow-scripts", "allow-same-origin");
  const rawWorkers = new Set<Worker>();
  let worker: OcrWorker | undefined;
  let closed = false;
  let rejectFailure: (error: Error) => void = () => {};
  const failure = new Promise<never>((_, reject) => {
    rejectFailure = reject;
  });
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let startupProgress = -1;
  const advanceStartup = (percent: number) => {
    if (closed || worker || percent <= startupProgress) return;
    startupProgress = percent;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () => rejectFailure(new Error(startupTimeoutMessage)),
      STARTUP_IDLE_MS,
    );
    onProgress(Math.round(percent));
  };
  const fail = () => {
    if (!closed)
      rejectFailure(
        new Error(
          "문자 인식 중 오류가 발생했어요. 사진을 보관하고 다시 시도하거나 직접 입력해 주세요.",
        ),
      );
  };
  const onAbort = () => {
    if (!closed) rejectFailure(aborted());
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const terminateApi = (value: OcrWorker) => {
    try {
      // A third-party shutdown promise must never keep the form busy forever.
      void Promise.resolve(value.terminate()).catch(() => {});
    } catch {
      /* Raw workers below are stopped independently. */
    }
  };
  async function bounded<T>(
    operation: Promise<T>,
    milliseconds: number,
    message: string,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        failure,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), milliseconds);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  const startup = async () => {
    advanceStartup(0);
    await new Promise<void>((resolve, reject) => {
      frame.onload = () => resolve();
      frame.onerror = () =>
        reject(
          new Error(
            "문자 인식 화면을 준비하지 못했어요. 직접 입력을 이용해 주세요.",
          ),
        );
      frame.srcdoc =
        '<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body></body></html>';
      document.body.appendChild(frame);
    });
    if (closed) throw new Error("문자 인식이 중단됐어요.");
    advanceStartup(2);
    const scope = frame.contentWindow as OcrWindow | null;
    if (!scope) throw new Error("문자 인식 화면을 준비하지 못했어요.");
    const NativeWorker = scope.Worker;
    scope.Worker = class extends NativeWorker {
      constructor(url: string | URL, workerOptions?: WorkerOptions) {
        super(url, workerOptions);
        if (closed) {
          this.terminate();
          return;
        }
        rawWorkers.add(this);
        this.addEventListener("error", (event) => {
          event.preventDefault();
          fail();
        });
        this.addEventListener("messageerror", fail);
      }
      terminate() {
        rawWorkers.delete(this);
        super.terminate();
      }
    };
    await new Promise<void>((resolve, reject) => {
      const script = scope.document.createElement("script");
      script.src = new URL("/ocr/tesseract.min.js", window.location.href).href;
      script.onload = () => resolve();
      script.onerror = () =>
        reject(
          new Error(
            "OCR 파일을 불러오지 못했어요. 사진을 보관하고 직접 입력해 주세요.",
          ),
        );
      scope.document.head.appendChild(script);
    });
    if (closed) throw new Error("문자 인식이 중단됐어요.");
    advanceStartup(5);
    if (!scope.Tesseract?.createWorker)
      throw new Error(
        "OCR 파일을 준비하지 못했어요. 직접 입력을 이용해 주세요.",
      );
    return scope.Tesseract.createWorker("kor+eng", 1, {
      workerPath: new URL("/ocr/worker.min.js", window.location.href).href,
      workerBlobURL: false,
      corePath: new URL("/ocr", window.location.href).href,
      langPath: new URL("/ocr/lang", window.location.href).href,
      cachePath: "carefolio-best-int-v1",
      errorHandler: fail,
      logger: (event: { progress?: number; status?: string }) => {
        if (
          closed ||
          typeof event.progress !== "number" ||
          !Number.isFinite(event.progress)
        )
          return;
        const fraction = Math.max(0, Math.min(1, event.progress));
        switch (event.status) {
          case "loading tesseract core":
            advanceStartup(6 + fraction * 8);
            break;
          case "initializing tesseract":
            advanceStartup(15 + fraction * 5);
            break;
          case "loading language traineddata":
            advanceStartup(21 + fraction * 24);
            break;
          case "initializing api":
            advanceStartup(46 + fraction * 4);
            break;
          case "recognizing text":
            onProgress(Math.round(50 + fraction * 50));
            break;
        }
      },
    }).then((created) => {
      // Startup may resolve after its deadline. Its API handle must not escape
      // cleanup even though every raw worker has already been terminated.
      if (closed) terminateApi(created);
      return created;
    });
  };
  try {
    worker = await bounded(
      startup(),
      STARTUP_TIMEOUT_MS,
      startupTimeoutMessage,
    );
    clearTimeout(idleTimer);
    const result = await bounded(
      Promise.resolve().then(() => options.paperPhoto
        ? readPaperPhoto(worker!, uri, () => closed || !!options.signal?.aborted)
        : worker!.recognize(uri)),
      RECOGNITION_TIMEOUT_MS,
      "사진에서 글자를 읽는 시간이 길어 중단했어요. 사진을 보관하고 직접 입력해 주세요.",
    );
    return result.data.text;
  } finally {
    closed = true;
    clearTimeout(idleTimer);
    options.signal?.removeEventListener("abort", onAbort);
    if (worker) terminateApi(worker);
    for (const raw of [...rawWorkers]) {
      try {
        raw.terminate();
      } catch {
        /* Continue stopping other owned workers. */
      }
    }
    rawWorkers.clear();
    frame.onload = null;
    frame.onerror = null;
    frame.remove();
  }
}

async function readPaperPhoto(worker: OcrWorker, uri: string, cancelled: () => boolean) {
  // One text block preserves horizontal rows in POS tables; straighten the
  // recognition bitmap only. The stored attachment is always the original.
  const result = await worker.recognize(uri, { rotateAuto: true, tessedit_pageseg_mode: "6" }, { text: true, tsv: true });
  const { text, tsv, rotateRadians } = result.data;
  if (!tsv || cancelled()) return result;
  const name = inspectPaperReceipt(text).details.productName;
  if (!name || !text.includes(name) || text.indexOf(name) !== text.lastIndexOf(name)) return result;
  const tokens = name.split(/\s+/);
  const candidates = tokens.filter(token => /^\d{2,6}$/.test(token));
  if (candidates.length !== 1) return result;
  const [token] = candidates;
  const words = tsv.split(/\r?\n/).map(line => line.split("\t"))
    .filter(col => col[0] === "5" && col[11] === token);
  if (words.length !== 1) return result;
  const [x, y, width, height] = words[0].slice(6, 10).map(Number);
  if (![x,y,width,height].every(Number.isFinite) || width < 4 || height < 4 || x < 5 || y < 5) return result;
  // The Korean and Latin models can disagree on digit-shaped letters. Read
  // only the same word with the Latin model. Never replace a digit based on
  // its shape alone or change quantities, prices, dates, or whole OCR text.
  try {
    await worker.reinitialize("eng");
    let first = "";
    for (const pad of [2, 5]) {
      if (cancelled()) return result;
      const { data } = await worker.recognize(uri, {
        rotateRadians,
        rectangle: { left: x-pad, top: y-pad, width: width+2*pad, height: height+2*pad },
        tessedit_pageseg_mode: "8",
      });
      const code = data.text.trim();
      if ((data.confidence ?? 0) < 85 || !/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]+$/.test(code) || code.length !== token.length) return result;
      const shapes: Record<string,string> = { B:"8", O:"0", I:"1", L:"1", S:"5", Z:"2" };
      if (Array.from(code.toUpperCase(), ch => shapes[ch] ?? ch).join("") !== token) return result;
      if (first && code !== first) return result;
      first = code;
    }
    const updated = name.replace(/\S+/g, part => part === token ? first : part);
    return { data: { text: text.replace(name, () => updated) } };
  } catch {
    // A secondary pass is optional. Keep the initial candidate available for
    // manual review if the worker cannot reinitialize.
    return result;
  }
}
