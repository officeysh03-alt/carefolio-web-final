import {
  normalizeReferenceModel,
  parseReferencePrices,
  validateReferencePrice,
  type ReferencePrice,
} from "./reference-prices.ts";

export type ReferenceCSVError = { row: number; message: string };
export type ReferenceCSVPreview = {
  records: ReferencePrice[];
  totalRows: number;
  added: number;
  skipped: number;
  errors: ReferenceCSVError[];
};

const required = [
  "model",
  "storageGB",
  "grade",
  "kind",
  "price",
  "source",
  "sourceUrl",
  "observedAt",
] as const;
const allowed = new Set<string>([...required, "sample", "category", "operation"]);
type CSVRow = { row: number; fields: string[] };

function parseCSV(text: string): {
  rows: CSVRow[];
  errors: ReferenceCSVError[];
} {
  const rows: CSVRow[] = [];
  let fields: string[] = [],
    field = "",
    quoted = false,
    closedQuote = false;
  let line = 1,
    rowStart = 1;
  const finishField = () => {
    fields.push(field);
    field = "";
    closedQuote = false;
  };
  const finishRow = () => {
    finishField();
    if (fields.some((value) => value.trim()))
      rows.push({ row: rowStart, fields });
    fields = [];
  };
  const malformed = () => ({
    rows,
    errors: [
      {
        row: rowStart,
        message: `CSV ${fields.length + 1}열: 따옴표 형식을 확인해 주세요.`,
      },
    ],
  });
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && text[index + 1] === "\n") index++;
        field += "\n";
        line++;
      } else field += char;
    } else if (char === ",") finishField();
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      finishRow();
      line++;
      rowStart = line;
    } else if (closedQuote) {
      if (char !== " " && char !== "\t") return malformed();
    } else if (char === '"') {
      if (field.trim()) return malformed();
      field = "";
      quoted = true;
    } else field += char;
  }
  if (quoted) return malformed();
  finishRow();
  return { rows, errors: [] };
}

function localToday(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1900 &&
    year <= 2200 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}
function integer(value: string, name: string): number {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value))
    throw new Error(
      `${name}: 올바른 정수 또는 세 자리 쉼표 구분 숫자를 입력해 주세요.`,
    );
  return Number(value.replaceAll(",", ""));
}
function signature(item: ReferencePrice): string {
  return JSON.stringify({
    model: normalizeReferenceModel(item.model),
    storageGB: item.storageGB,
    category: item.category,
    grade: item.grade,
    operation: item.operation ?? "unknown",
    kind: item.kind,
    price: item.price,
    source: item.source,
    sourceUrl: item.sourceUrl,
    observedAt: item.observedAt,
    sample: item.sample === true,
  });
}
function contextual(error: unknown): string {
  const message =
    error instanceof Error ? error.message : "가격 자료를 확인해 주세요.";
  if (/^(storageGB|price|sample|observedAt):/.test(message)) return message;
  if (message.startsWith("작동 상태")) return `operation: ${message}`;
  const field = /용량 선택 품목/.test(message)
    ? "category"
    : /모델명/.test(message)
    ? "model"
    : /용량/.test(message)
      ? "storageGB"
      : /외관/.test(message)
        ? "grade"
        : /가격 종류/.test(message)
          ? "kind"
          : /확인일/.test(message)
            ? "observedAt"
            : /주소|HTTPS/.test(message)
              ? "sourceUrl"
              : /출처/.test(message)
                ? "source"
                : "price";
  return `${field}: ${message}`;
}

/** Preview only. A single bad row makes the entire proposed import atomic. */
export function previewReferenceCSV(
  text: string,
  existing: ReferencePrice[],
  now = localToday(),
): ReferenceCSVPreview {
  const original = Array.isArray(existing) ? existing.slice() : [];
  const fail = (message: string): ReferenceCSVPreview => ({
    records: original,
    totalRows: 0,
    added: 0,
    skipped: 0,
    errors: [{ row: 1, message }],
  });
  if (typeof text !== "string")
    return fail("CSV 파일은 UTF-8 텍스트여야 합니다.");
  if (new TextEncoder().encode(text).byteLength > 2 * 1024 * 1024)
    return fail("CSV 파일은 2MiB 이하로 선택해 주세요.");
  if (!validDate(now))
    return fail("observedAt: 기준일 형식이 올바르지 않습니다.");
  let validatedExisting: ReferencePrice[];
  try {
    validatedExisting = parseReferencePrices(existing);
  } catch {
    return fail(
      "기존 참고가격 자료를 먼저 확인해 주세요. 가져오기는 적용하지 않았습니다.",
    );
  }
  const parsed = parseCSV(text.replace(/^\uFEFF/, ""));
  const totalRows = Math.max(0, parsed.rows.length - 1);
  const result: ReferenceCSVPreview = {
    records: original,
    totalRows,
    added: 0,
    skipped: 0,
    errors: parsed.errors,
  };
  if (parsed.errors.length) return result;
  const header = parsed.rows[0];
  if (!header) return fail("CSV 헤더와 가격 자료 행을 입력해 주세요.");
  const columns = header.fields.map((value) => value.trim());
  const seenHeaders = new Set<string>();
  columns.forEach((name, index) => {
    if (!allowed.has(name))
      result.errors.push({
        row: header.row,
        message: `CSV ${index + 1}열: 지원하지 않는 헤더입니다.`,
      });
    if (seenHeaders.has(name))
      result.errors.push({
        row: header.row,
        message: `CSV ${index + 1}열: 헤더가 중복되어 있습니다.`,
      });
    seenHeaders.add(name);
  });
  const missing = required.filter((name) => !seenHeaders.has(name));
  if (missing.length)
    result.errors.push({
      row: header.row,
      message: `필수 헤더가 없습니다: ${missing.join(", ")}`,
    });
  if (!totalRows)
    result.errors.push({
      row: header.row + 1,
      message: "헤더 다음에 실제 가격 자료를 입력해 주세요.",
    });
  if (totalRows > 10000)
    result.errors.push({
      row: header.row + 1,
      message: "CSV 가격 자료는 10,000행 이하로 가져올 수 있어요.",
    });
  if (result.errors.length) return result;

  const fingerprints = new Set(validatedExisting.map(signature));
  const ids = new Set(validatedExisting.map((item) => item.id));
  const prefix = `csv-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
  let serial = 0;
  const additions: ReferencePrice[] = [];
  for (const row of parsed.rows.slice(1)) {
    if (row.fields.length !== columns.length) {
      result.errors.push({
        row: row.row,
        message:
          "CSV 열 개수가 헤더와 다릅니다. 쉼표와 따옴표를 확인해 주세요.",
      });
      continue;
    }
    const input = Object.fromEntries(
      columns.map((name, index) => [name, row.fields[index].trim()]),
    );
    try {
      if (input.sample && !["true", "false"].includes(input.sample))
        throw new Error("sample: true 또는 false로 입력하거나 비워 주세요.");
      let id: string;
      do {
        id = `${prefix}-${(serial++).toString(36)}`;
      } while (ids.has(id));
      const validated = validateReferencePrice({
        id,
        model: input.model,
        storageGB: input.category && !input.storageGB ? undefined : integer(input.storageGB, "storageGB"),
        category: input.category || undefined,
        grade: input.grade,
        operation: input.operation || undefined,
        kind: input.kind,
        price: integer(input.price, "price"),
        source: input.source,
        sourceUrl: input.sourceUrl,
        observedAt: input.observedAt,
        sample: input.sample === "true",
      });
      if (validated.observedAt > now)
        throw new Error("observedAt: 확인일은 기준일 이후일 수 없습니다.");
      const key = signature(validated);
      if (fingerprints.has(key)) {
        result.skipped++;
        continue;
      }
      fingerprints.add(key);
      ids.add(id);
      additions.push(validated);
      if (original.length + additions.length > 10000)
        result.errors.push({
          row: row.row,
          message:
            "보관한 자료와 합쳐 10,000건을 넘습니다. 기존 기록은 유지됩니다.",
        });
    } catch (error) {
      result.errors.push({ row: row.row, message: contextual(error) });
    }
  }
  if (!result.errors.length) {
    result.records = [...original, ...additions];
    result.added = additions.length;
  }
  return result;
}
