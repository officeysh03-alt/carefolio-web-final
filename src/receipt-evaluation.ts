import { normalizeIntake, type IntakeFields } from "./intake.ts";
import { isDate } from "./domain.ts";

export const evaluationFields = [
  "name",
  "model",
  "serial",
  "purchaseDate",
  "price",
  "store",
] as const;
export type EvaluationField = (typeof evaluationFields)[number];
export type EvaluationRow = {
  id: string;
  inputMethod: "receipt" | "order" | "label";
  /** Omit unannotated fields. Use null only when evidence confirms absence. */
  groundTruth: Partial<{
    [K in EvaluationField]: Exclude<IntakeFields[K], undefined> | null;
  }>;
  recognizedText: string;
  groundTruthText?: string;
  sample?: boolean;
};
type FieldScore = {
  /** Only annotated, populated ground truth is in this denominator. */
  support: number;
  correct: number;
  accuracy: number | null;
  absentSupport: number;
  absentCorrect: number;
  absenceAccuracy: number | null;
  falseFilled: number;
};
const MAX_TEXT = 30000;
const MAX_EDIT_CELLS = 4_000_000;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function validateRow(value: unknown): EvaluationRow {
  if (
    !object(value) ||
    typeof value.id !== "string" ||
    !value.id.trim() ||
    value.id.length > 100
  )
    throw new Error("평가 행에는 100자 이하의 익명 ID가 필요합니다.");
  if (!["receipt", "order", "label"].includes(value.inputMethod as string))
    throw new Error(`평가 행 ${value.id}: 지원하지 않는 입력 방법입니다.`);
  if (
    typeof value.recognizedText !== "string" ||
    value.recognizedText.length > MAX_TEXT
  )
    throw new Error(
      `평가 행 ${value.id}: 인식 원문은 30,000자 이하여야 합니다.`,
    );
  if (
    value.groundTruthText !== undefined &&
    (typeof value.groundTruthText !== "string" ||
      value.groundTruthText.length > MAX_TEXT)
  )
    throw new Error(
      `평가 행 ${value.id}: 수기 전사 원문은 30,000자 이하여야 합니다.`,
    );
  if (value.sample !== undefined && typeof value.sample !== "boolean")
    throw new Error(
      `평가 행 ${value.id}: sample은 true 또는 false여야 합니다.`,
    );
  if (!object(value.groundTruth))
    throw new Error(`평가 행 ${value.id}: 정답 필드 객체가 필요합니다.`);
  for (const [field, expected] of Object.entries(value.groundTruth)) {
    if (!(evaluationFields as readonly string[]).includes(field))
      throw new Error(`평가 행 ${value.id}: 알 수 없는 정답 필드가 있습니다.`);
    if (expected === null) continue;
    if (field === "price") {
      if (
        !Number.isSafeInteger(expected) ||
        (expected as number) < 0 ||
        (expected as number) > 1e10
      )
        throw new Error(
          `평가 행 ${value.id}: 정답 금액은 0 이상의 원 단위 숫자 또는 null이어야 합니다.`,
        );
    } else if (
      typeof expected !== "string" ||
      !expected.trim() ||
      expected.length > MAX_TEXT
    ) {
      throw new Error(
        `평가 행 ${value.id}: 빈 정답 문자열을 사용하지 마세요. 미주석은 필드를 생략하고, 실제 부재는 null로 표시하세요.`,
      );
    }
    if (field === "purchaseDate" && !isDate(expected as string))
      throw new Error(
        `평가 행 ${value.id}: 정답 구매일은 유효한 YYYY-MM-DD 날짜 또는 null이어야 합니다.`,
      );
  }
  return value as EvaluationRow;
}

/** Levenshtein distance on Unicode code points, not UTF-16 code units. */
export function codePointEditDistance(
  reference: string,
  hypothesis: string,
): number {
  let a = Array.from(reference),
    b = Array.from(hypothesis);
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix])
    prefix++;
  a = a.slice(prefix);
  b = b.slice(prefix);
  let suffix = 0;
  while (
    suffix < a.length &&
    suffix < b.length &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  )
    suffix++;
  if (suffix) {
    a = a.slice(0, -suffix);
    b = b.slice(0, -suffix);
  }
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (a.length * b.length > MAX_EDIT_CELLS)
    throw new Error(
      "CER 계산량 한도를 초과했습니다. 필드 평가는 유지하고 긴 원문 쌍은 CER에서 제외합니다.",
    );
  if (a.length < b.length) [a, b] = [b, a];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = next;
  }
  return previous[b.length];
}

/** Evaluates caller-provided text plus extraction. This never executes image OCR. */
export function evaluateReceipts(
  input: unknown,
  options: { includeSamples?: boolean } = {},
) {
  if (!Array.isArray(input) || input.length > 2000)
    throw new Error("평가 입력은 2,000행 이하의 배열이어야 합니다.");
  const rows = input.map(validateRow);
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error("평가 행 ID가 중복됩니다.");
  const included = rows.filter(
    (row) => options.includeSamples === true || row.sample !== true,
  );
  const fields = Object.fromEntries(
    evaluationFields.map((field) => [
      field,
      {
        support: 0,
        correct: 0,
        accuracy: null,
        absentSupport: 0,
        absentCorrect: 0,
        absenceAccuracy: null,
        falseFilled: 0,
      },
    ]),
  ) as Record<EvaluationField, FieldScore>;
  let annotatedRows = 0,
    unannotatedRows = 0,
    populatedRows = 0,
    allFieldsCorrect = 0;
  let transcriptionRows = 0,
    referenceCharacters = 0,
    characterEdits = 0,
    skippedForSize = 0,
    emptyReferenceRows = 0;
  for (const row of included) {
    const candidates = normalizeIntake(
      row.recognizedText,
      row.inputMethod,
    ).fields;
    let hasPopulated = false,
      allCorrect = true;
    const annotations = Object.entries(row.groundTruth) as [
      EvaluationField,
      string | number | null,
    ][];
    if (annotations.length) annotatedRows++;
    else unannotatedRows++;
    for (const [field, expected] of annotations) {
      const score = fields[field];
      const actual = candidates[field];
      if (expected === null) {
        score.absentSupport++;
        if (actual === undefined) score.absentCorrect++;
        else {
          score.falseFilled++;
          allCorrect = false;
        }
      } else {
        hasPopulated = true;
        score.support++;
        if (actual === expected) score.correct++;
        else allCorrect = false;
      }
    }
    if (hasPopulated) {
      populatedRows++;
      if (allCorrect) allFieldsCorrect++;
    }
    if (row.groundTruthText !== undefined) {
      try {
        const edits = codePointEditDistance(
          row.groundTruthText,
          row.recognizedText,
        );
        const length = Array.from(row.groundTruthText).length;
        transcriptionRows++;
        if (!length) emptyReferenceRows++;
        referenceCharacters += length;
        characterEdits += edits;
      } catch {
        skippedForSize++;
      }
    }
  }
  for (const score of Object.values(fields)) {
    score.accuracy = score.support ? score.correct / score.support : null;
    score.absenceAccuracy = score.absentSupport
      ? score.absentCorrect / score.absentSupport
      : null;
  }
  return {
    evaluationType: "provided-text-field-extraction" as const,
    imageOcrExecuted: false as const,
    sourceRows: rows.length,
    excludedSampleRows: rows.length - included.length,
    includedRows: included.length,
    realRows: included.filter((row) => row.sample !== true).length,
    includedSampleRows: included.filter((row) => row.sample === true).length,
    annotatedRows,
    unannotatedRows,
    fields,
    allAnnotatedFields: {
      // Null-only and unannotated rows must never inflate this success rate.
      support: populatedRows,
      correct: allFieldsCorrect,
      accuracy: populatedRows ? allFieldsCorrect / populatedRows : null,
    },
    cer: {
      transcriptionRows,
      referenceCharacters,
      characterEdits,
      value: referenceCharacters ? characterEdits / referenceCharacters : null,
      emptyReferenceRows,
      skippedForSize,
    },
  };
}
