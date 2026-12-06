import type { PDFPageProxy } from "pdfjs-dist";

type Box = { x: number; y: number; w: number; h: number };
type Viewport = ReturnType<PDFPageProxy["getViewport"]>;
type Operators = typeof import("pdfjs-dist").OPS;
type Shape = { pixels: Float32Array; ratio: number };
const median = (xs: number[]) =>
  xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// "Print to PDF" can paint each character as a filled outline instead of text.
// Its transformed path bounds give reliable character locations even when mixed
// Korean / Latin words confuse Tesseract. Scans have no such outlines.
async function outlineRows(
  page: PDFPageProxy,
  viewport: Viewport,
  ops: Operators,
) {
  const list = await page.getOperatorList();
  if (list.fnArray.length > 30000) return [];
  let transform = new DOMMatrix(viewport.transform);
  const stack: DOMMatrix[] = [];
  const boxes: Box[] = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const op = list.fnArray[i];
    const args = list.argsArray[i];
    if (op === ops.save) stack.push(transform);
    else if (op === ops.restore) transform = stack.pop() ?? transform;
    else if (op === ops.transform)
      transform = transform.multiply(new DOMMatrix(args));
    else if (op === ops.constructPath && args[0] === ops.fill && args[2]) {
      const [x0, y0, x1, y1] = args[2];
      const a = transform.transformPoint({ x: x0, y: y0 });
      const b = transform.transformPoint({ x: x1, y: y1 });
      const w = Math.abs(b.x - a.x),
        h = Math.abs(b.y - a.y);
      if (
        w >= 1 &&
        h >= 1 &&
        w < viewport.width * 0.04 &&
        h < viewport.height * 0.034
      )
        boxes.push({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h });
    }
  }
  const rows: Box[][] = [];
  // Use the central band to attach a short comma or dot to its text line.
  for (const box of boxes.sort((a, b) => a.y - b.y)) {
    const row = rows[rows.length - 1];
    const mid = box.y + box.h / 2;
    if (row && mid < row[0].y + row[0].h * 1.35) row.push(box);
    else rows.push([box]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

// Normalize ink coverage in a tight rectangle. Absolute size and position are
// irrelevant; retain the aspect ratio so a narrow 'l' cannot match a wide glyph.
function shape(context: CanvasRenderingContext2D, box: Box): Shape | undefined {
  const x = Math.max(0, Math.floor(box.x)),
    y = Math.max(0, Math.floor(box.y));
  const w = Math.min(context.canvas.width, Math.ceil(box.x + box.w)) - x;
  const h = Math.min(context.canvas.height, Math.ceil(box.y + box.h)) - y;
  if (w < 1 || h < 1) return;
  const data = context.getImageData(x, y, w, h).data;
  let l = w,
    r = -1,
    t = h,
    b = -1;
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      if (data[(row * w + col) * 4] >= 165) continue;
      l = Math.min(l, col);
      r = Math.max(r, col);
      t = Math.min(t, row);
      b = Math.max(b, row);
    }
  if (r < l || b < t) return;
  const width = r - l + 1,
    height = b - t + 1;
  const pixels = new Float32Array(16 * 20);
  for (let j = 0; j < 20; j++)
    for (let i = 0; i < 16; i++) {
      let sum = 0;
      for (let sy = 0; sy < 3; sy++)
        for (let sx = 0; sx < 3; sx++) {
          const col = l + Math.floor(((i + (sx + 0.5) / 3) * width) / 16);
          const row = t + Math.floor(((j + (sy + 0.5) / 3) * height) / 20);
          sum += data[(row * w + col) * 4];
        }
      pixels[j * 16 + i] = sum / (9 * 255);
    }
  return { pixels, ratio: width / height };
}

function difference(a: Shape, b: Shape) {
  const aspect = 0.18 * Math.abs(Math.log(a.ratio / b.ratio));
  if (aspect > 0.22) return aspect;
  let sum = 0;
  for (let i = 0; i < a.pixels.length; i++)
    sum += (a.pixels[i] - b.pixels[i]) ** 2;
  return aspect + sum / a.pixels.length;
}

function glyphTemplates(characters: Set<string>) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 98;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const templates = new Map<string, Shape[]>();
  for (const ch of characters) {
    const shapes: Shape[] = [];
    const fonts = /[가-힣]/.test(ch)
      ? ['"Malgun Gothic"', '"Apple SD Gothic Neo"', "sans-serif"]
      : ["Arial", '"Segoe UI"', "sans-serif"];
    for (const family of fonts)
      for (const weight of [400, 700]) {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 98, 98);
        ctx.font = `${weight} 68px ${family}`;
        ctx.fillStyle = "black";
        ctx.fillText(ch, 8, 72);
        const sample = shape(ctx, { x: 0, y: 0, w: 98, h: 98 });
        if (sample) shapes.push(sample);
      }
    templates.set(ch, shapes);
  }
  canvas.width = canvas.height = 0;
  return templates;
}

export async function recoverPdfProductText(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  viewport: Viewport,
  raw: string,
  ops: Operators,
) {
  if (!/NAVER\s*FINANCIAL/i.test(raw)) return raw;
  const lines = raw.split(/\r?\n/);
  const first = lines.findIndex((v) => /^\s*상\s*품\s*명(?=\s|:|：|$)/.test(v));
  const stop = lines.findIndex(
    (v, i) => i > first && /^\s*회\s*사\s*명/.test(v),
  );
  if (first < 0 || stop < 0 || stop - first > 12) return raw;
  const original = lines
    .slice(first, stop)
    .map((v, i) => (i ? v : v.replace(/^\s*상\s*품\s*명[\s:：]*/, "")).trim())
    .filter(Boolean);
  if (!original.length || original.join("").length > 300) return raw;
  const rows = await outlineRows(page, viewport, ops);
  if (!rows.length) return raw;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return raw;
  const latin =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789,.-()/+&";
  const templates = glyphTemplates(
    new Set(
      latin +
        "상품명회사" +
        (original.join("").match(/[가-힣]/g) || []).join(""),
    ),
  );
  const cache = new Map<Box, Shape | undefined>();
  const get = (box: Box) => {
    if (!cache.has(box)) cache.set(box, shape(ctx, box));
    return cache.get(box);
  };
  const score = (sample: Shape | undefined, ch: string) =>
    sample
      ? Math.min(
          ...(templates.get(ch) || []).map((ref) => difference(sample, ref)),
        )
      : Infinity;
  const labelMatches = (row: Box[], label: string) =>
    row.length >= label.length &&
    [...label].every((ch, i) => score(get(row[i]), ch) < 0.15);
  const start = rows.findIndex((row) => labelMatches(row, "상품명"));
  if (start < 0) return raw;
  const end = rows.findIndex(
    (row, i) => i > start && labelMatches(row, "회사명"),
  );
  if (end !== start + original.length) return raw;
  const corrected: string[] = [];
  for (let i = 0; i < original.length; i++) {
    const boxes = i ? rows[start + i] : rows[start].slice(3);
    if (!boxes.length || boxes.length > 200) return raw;
    const koreans = [...original[i].matchAll(/[가-힣]/g)];
    const originalLatin = original[i].match(/[a-z\d]+/gi) || [];
    let next = 0,
      value = "";
    let previousKorean: number | undefined;
    const height = median(boxes.map((box) => box.h));
    for (let j = 0; j < boxes.length; j++) {
      const box = boxes[j],
        sample = get(box);
      let best = "",
        loss = Infinity;
      for (const ch of latin) {
        const distance = score(sample, ch);
        if (distance < loss) {
          best = ch;
          loss = distance;
        }
      }
      const korean = koreans[next];
      const koreanLoss = korean ? score(sample, korean[0]) : Infinity;
      let space =
        j > 0 && box.x - boxes[j - 1].x - boxes[j - 1].w > height * 0.24;
      if (korean && koreanLoss < Math.min(0.2, loss + 0.025)) {
        best = korean[0];
        if (previousKorean !== undefined)
          space = /\s/.test(
            original[i].slice(previousKorean + 1, korean.index),
          );
        previousKorean = korean.index;
        next++;
      } else if (loss > 0.12) {
        // Unfamiliar font, punctuation or unaligned Korean OCR: do not guess.
        return raw;
      } else previousKorean = undefined;
      if (space) value += " ";
      value += best;
    }
    if (next !== koreans.length) return raw;
    // Shape normalization can make 'O' and 'o' identical. When the original
    // spelling agrees on every letter and digit, preserve its case.
    corrected.push(
      value.replace(/[a-z\d]+/gi, (word) => {
        const matches = new Set(
          originalLatin.filter(
            (src) => src.toLowerCase() === word.toLowerCase(),
          ),
        );
        return matches.size === 1 ? [...matches][0] : word;
      }),
    );
  }
  lines.splice(first, stop - first, "상품명 " + corrected.join("\n"));
  return lines.join("\n");
}
