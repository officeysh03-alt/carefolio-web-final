import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateReceipts,
  codePointEditDistance,
} from "../src/receipt-evaluation.ts";

test("populated exact matches use only explicitly annotated fields and report separate absence errors", () => {
  const result = evaluateReceipts([
    {
      id: "one",
      inputMethod: "receipt",
      groundTruth: {
        name: "Galaxy Tab",
        model: "SM-X",
        price: 990000,
        store: null,
      },
      recognizedText:
        "상품명: Galaxy Tab\n모델명: SM-X\n합계: 990,000원\n구매처: 잘못 채운 매장",
    },
    {
      id: "two",
      inputMethod: "order",
      groundTruth: { name: "다른 제품", store: null },
      recognizedText: "상품명: Galaxy Tab",
    },
  ]);
  assert.equal(result.fields.name.support, 2);
  assert.equal(result.fields.name.correct, 1);
  assert.equal(result.fields.name.accuracy, 0.5);
  assert.equal(result.fields.store.support, 0);
  assert.equal(result.fields.store.accuracy, null);
  assert.equal(result.fields.store.absentSupport, 2);
  assert.equal(result.fields.store.absentCorrect, 1);
  assert.equal(result.fields.store.falseFilled, 1);
  assert.equal(result.allAnnotatedFields.support, 2);
  assert.equal(result.allAnnotatedFields.correct, 0);
});
test("unannotated and absence-only rows cannot inflate populated or all-fields success", () => {
  const result = evaluateReceipts([
    {
      id: "unannotated",
      inputMethod: "receipt",
      groundTruth: {},
      recognizedText: "상품명: 자동 추출됐어도 평가하지 않음",
    },
    {
      id: "absent-only",
      inputMethod: "label",
      groundTruth: { price: null, purchaseDate: null },
      recognizedText: "제조일: 2026.10.01",
    },
  ]);
  assert.equal(result.unannotatedRows, 1);
  assert.equal(result.fields.name.support, 0);
  assert.equal(result.fields.name.accuracy, null);
  assert.equal(result.fields.price.absentCorrect, 1);
  assert.deepEqual(result.allAnnotatedFields, {
    support: 0,
    correct: 0,
    accuracy: null,
  });
  assert.equal(result.imageOcrExecuted, false);
});
test("synthetic sample rows are excluded unless explicitly requested", () => {
  const rows = [
    {
      id: "synthetic",
      sample: true,
      inputMethod: "receipt",
      groundTruth: { name: "합성 기기" },
      recognizedText: "상품명: 합성 기기",
    },
  ];
  const realOnly = evaluateReceipts(rows);
  assert.equal(realOnly.realRows, 0);
  assert.equal(realOnly.excludedSampleRows, 1);
  assert.equal(realOnly.fields.name.accuracy, null);
  const debug = evaluateReceipts(rows, { includeSamples: true });
  assert.equal(debug.includedSampleRows, 1);
  assert.equal(debug.realRows, 0);
  assert.equal(debug.fields.name.correct, 1);
});
test("explicit zero-price truth is populated and is not credited as an absent value", () => {
  const result = evaluateReceipts([
    {
      id: "free",
      inputMethod: "receipt",
      groundTruth: { price: 0 },
      recognizedText: "합계: 0원",
    },
  ]);
  assert.equal(result.fields.price.support, 1);
  assert.equal(result.fields.price.absentSupport, 0);
  assert.equal(result.fields.price.correct, 0); // Current extraction does not return zero: expose that limitation.
});
test("optional CER uses Unicode code points, retains insertions, and needs independent transcription", () => {
  assert.equal(codePointEditDistance("a😀b", "a😁b"), 1);
  assert.equal(codePointEditDistance("가", "가😀"), 1);
  const result = evaluateReceipts([
    {
      id: "transcribed",
      inputMethod: "receipt",
      groundTruth: {},
      groundTruthText: "a😀b",
      recognizedText: "a😁b",
    },
    {
      id: "no-transcription",
      inputMethod: "receipt",
      groundTruth: {},
      recognizedText: "not silently used as truth",
    },
  ]);
  assert.equal(result.cer.transcriptionRows, 1);
  assert.equal(result.cer.referenceCharacters, 3);
  assert.equal(result.cer.characterEdits, 1);
  assert.equal(result.cer.value, 1 / 3);
  assert.equal(
    evaluateReceipts([
      {
        id: "empty",
        inputMethod: "receipt",
        groundTruth: {},
        groundTruthText: "",
        recognizedText: "😀",
      },
    ]).cer.value,
    null,
  );
});
test("CER resource limits do not invent scores or prevent independent field evaluation", () => {
  const result = evaluateReceipts([
    {
      id: "long",
      inputMethod: "receipt",
      groundTruth: { name: null },
      groundTruthText: "가".repeat(2100),
      recognizedText: "나".repeat(2100),
    },
  ]);
  assert.equal(result.cer.skippedForSize, 1);
  assert.equal(result.cer.value, null);
  assert.equal(result.fields.name.absentCorrect, 1);
});
test("empty annotations, typos, wrong price types, duplicate IDs and oversized text are rejected", () => {
  const row = {
    id: "r",
    inputMethod: "receipt",
    groundTruth: {},
    recognizedText: "",
  };
  for (const groundTruth of [
    { name: "" },
    { name: " " },
    { price: "0" },
    { modelName: "X" },
    { price: undefined },
    { purchaseDate: "2026-02-31" },
  ])
    assert.throws(() => evaluateReceipts([{ ...row, groundTruth }]));
  assert.throws(() => evaluateReceipts([row, row]));
  assert.throws(() =>
    evaluateReceipts([{ ...row, recognizedText: "x".repeat(30001) }]),
  );
});
test("label evaluation never credits purchase facts copied from manufacturing-looking text", () => {
  const result = evaluateReceipts([
    {
      id: "label",
      inputMethod: "label",
      groundTruth: {
        model: "LABEL-1",
        serial: "S1",
        price: null,
        purchaseDate: null,
      },
      recognizedText:
        "모델명: LABEL-1\n일련번호: S1\n구매일: 2026.10.01\n합계: 500,000원",
    },
  ]);
  assert.equal(result.fields.model.correct, 1);
  assert.equal(result.fields.serial.correct, 1);
  assert.equal(result.fields.price.absentCorrect, 1);
  assert.equal(result.fields.price.falseFilled, 0);
  assert.equal(result.allAnnotatedFields.correct, 1);
});
