import { test } from "node:test";
import assert from "node:assert/strict";
import { previewReferenceCSV } from "../src/reference-csv.ts";
import type { ReferencePrice } from "../src/reference-prices.ts";

const header =
  "model,storageGB,grade,kind,price,source,sourceUrl,observedAt,sample";
const now = "2026-11-11";
const row = (suffix = "a", price = "500000") =>
  `Galaxy S24,256,good,listing,${price},가상 단위 검사 자료,https://market.example.com/${suffix},2026-11-01,false`;
const preview = (text: string, existing: ReferencePrice[] = []) =>
  previewReferenceCSV(text, existing, now);

test("CSV BOM CRLF empty rows and quoted commas quotes and newlines are parsed", () => {
  const text = `\uFEFF${header}\r\n\r\nGalaxy S24,256,good,listing,"500,000","검사 자료, ""인용""\r\n둘째 줄",https://market.example.com/a,2026-11-01,false\r\n,,, ,,,,,\r\n`;
  const result = preview(text);
  assert.deepEqual(result.errors, []);
  assert.equal(result.totalRows, 1);
  assert.equal(result.added, 1);
  assert.equal(result.records[0].price, 500000);
  assert.equal(result.records[0].source, '검사 자료, "인용"\n둘째 줄');
});

test("CSV headers can be reordered and sample is optional", () => {
  const result = preview(
    "price,kind,model,grade,storageGB,source,sourceUrl,observedAt\n500000,listing,Galaxy S24,good,256,가상 자료,https://market.example.com/a,2026-11-01",
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.records[0].sample, false);
});

test("CSV imports preserve operation, treat missing status as unknown, and deduplicate legacy rows", () => {
  const saved = preview(`${header}\n${row()}`).records;
  assert.equal(saved[0].operation, "unknown");
  const result = preview([`${header},operation`, ...["working","impaired","broken","unknown",""].map(v => row() + "," + v)].join("\n"), saved);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.records.map(r => r.operation), ["unknown", "working", "impaired", "broken"]);
  assert.equal(result.skipped, 2);
  assert.match(preview(`${header},operation\n${row()},untested`).errors[0].message, /^operation:/);
});

test("peripheral prices without a capacity round-trip without mixing categories", () => {
  const noCapacity = row().replace("Galaxy S24,256", "Model One,");
  const csv = `${header},category\n${noCapacity},keyboard\n${noCapacity},audio`;
  const first = preview(csv);
  assert.deepEqual(first.errors, []);
  assert.deepEqual(first.records.map(item => [item.category, item.storageGB]), [
    ["keyboard", undefined],
    ["audio", undefined],
  ]);
  const second = preview(csv, first.records);
  assert.equal(second.skipped, 2);
  assert.equal(second.added, 0);
  assert.match(preview(`${header}\n${noCapacity}`).errors[0].message, /storageGB/);
});

test("CSV rejects duplicate missing unknown headers and empty or header-only files", () => {
  for (const input of [
    "",
    " \r\n",
    header,
    `${header},unknown\n${row()},extra`,
    `${header},model\n${row()},Galaxy S24`,
    "model,price\nGalaxy S24,500000",
  ]) {
    const result = preview(input);
    assert.ok(result.errors.length > 0);
    assert.equal(result.added, 0);
    assert.deepEqual(result.records, []);
  }
});

test("a bad data row prevents every new CSV record from being applied", () => {
  const existing = preview(`${header}\n${row("existing")}`).records;
  const before = structuredClone(existing);
  const result = preview(
    `${header}\n${row("valid")}\n${row("bad", "1e6")}`,
    existing,
  );
  assert.equal(result.totalRows, 2);
  assert.equal(result.errors[0].row, 3);
  assert.match(result.errors[0].message, /price:/);
  assert.equal(result.added, 0);
  assert.deepEqual(result.records, before);
  assert.notEqual(result.records, existing);
  assert.deepEqual(existing, before);
});

test("CSV numeric grouping and sample values are strict and real zero is not a price", () => {
  for (const price of ["1e6", "+1", "1.5", "-1", "0", "1000000001", '"1,23"']) {
    const result = preview(`${header}\n${row("bad", price)}`);
    assert.ok(result.errors.length > 0, price);
    assert.match(result.errors[0].message, /price:/);
  }
  const valid = preview(
    `${header}\n${row("a", '"1,000,000"').replace(/false$/, "true")}`,
  );
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.records[0].price, 1000000);
  assert.equal(valid.records[0].sample, true);
  assert.ok(
    preview(`${header}\n${row().replace(/false$/, "TRUE")}`).errors.some(
      (error) => error.message.startsWith("sample:"),
    ),
  );
});

test("CSV source and date validation have row and field context without echoing raw content", () => {
  const badSource = preview(
    `${header}\n${row().replace("https://market.example.com/a", "https://127.0.0.1/private-secret")}`,
  );
  assert.equal(badSource.errors[0].row, 2);
  assert.match(badSource.errors[0].message, /sourceUrl:/);
  assert.equal(badSource.errors[0].message.includes("private-secret"), false);
  const future = preview(
    `${header}\n${row().replace("2026-11-01", "2026-11-12")}`,
  );
  assert.match(future.errors[0].message, /observedAt:/);
  assert.ok(
    preview(`${header}\n${row().replace("2026-11-01", "2026-02-30")}`).errors
      .length,
  );
  assert.ok(
    preview(`${header}\n${row().replace(",good,", ",unknown,")}`).errors.some(
      (error) => error.message.startsWith("grade:"),
    ),
  );
});

test("CSV duplicate signatures ignore IDs and canonical URL tracking variants", () => {
  const existing = preview(`${header}\n${row("a")}`).records;
  const text = `${header}\n${row("a?utm_source=mail#detail").replace("Galaxy S24", "GALAXY-S24")}\n${row("new")}\n${row("new")}`;
  const result = preview(text, existing);
  assert.deepEqual(result.errors, []);
  assert.equal(result.totalRows, 3);
  assert.equal(result.added, 1);
  assert.equal(result.skipped, 2);
  assert.equal(result.records.length, 2);
  assert.equal(result.records[0].id, existing[0].id);
  assert.notEqual(result.records[1].id, existing[0].id);
  assert.equal(new Set(result.records.map((item) => item.id)).size, 2);
  const repeated = preview(text, result.records);
  assert.equal(repeated.added, 0);
  assert.equal(repeated.skipped, 3);
});

test("CSV retains different observations and keeps sample records distinct", () => {
  const result = preview(
    `${header}\n${row("a")}\n${row("a", "600000")}\n${row("a").replace("2026-11-01", "2026-11-02")}\n${row("a").replace(/false$/, "true")}`,
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.added, 4);
  assert.equal(new Set(result.records.map((item) => item.id)).size, 4);
});

test("CSV malformed quoting and mismatched columns are atomic", () => {
  for (const input of [
    `${header}\n"Galaxy S24,256,good,listing,500000,source`,
    `${header}\n"Galaxy S24"x,256,good,listing,500000,source,https://market.example.com/a,2026-11-01,false`,
    `${header}\n${row()},extra`,
  ]) {
    const result = preview(input);
    assert.ok(result.errors.length > 0);
    assert.equal(result.added, 0);
    assert.deepEqual(result.records, []);
    assert.equal(result.errors[0].row, 2);
  }
});

test("CSV physical error rows account for newlines inside quoted fields", () => {
  const text = `${header}\nGalaxy S24,256,good,listing,500000,"line1\nline2",https://market.example.com/a,2026-11-01,false\n${row("bad", "NaN")}`;
  const result = preview(text);
  assert.equal(result.totalRows, 2);
  assert.equal(result.errors[0].row, 4);
});

test("CSV import limits bytes rows and combined records without changing existing data", () => {
  assert.ok(
    preview("가".repeat(700000)).errors.some((error) =>
      /2MiB/.test(error.message),
    ),
  );
  const tooMany = preview(
    `${header}\n${Array.from({ length: 10001 }, (_, index) => row(`a${index}`)).join("\n")}`,
  );
  assert.equal(tooMany.totalRows, 10001);
  assert.ok(tooMany.errors.some((error) => /10,000행/.test(error.message)));
  const base = preview(`${header}\n${row("base")}`).records[0];
  const existing = Array.from({ length: 10000 }, (_, index) => ({
    ...base,
    id: `existing-${index}`,
    sourceUrl: `https://market.example.com/existing/${index}`,
  }));
  const overCap = preview(`${header}\n${row("new")}`, existing);
  assert.equal(overCap.records.length, 10000);
  assert.equal(overCap.added, 0);
  assert.ok(
    overCap.errors.some((error) => /合|합쳐 10,000건/.test(error.message)),
  );
});
