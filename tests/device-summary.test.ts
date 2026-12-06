import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDeviceSummary,
  deviceSummaryFilename,
} from "../src/device-summary.ts";
import { makeDemo, type Device } from "../src/domain.ts";

function fixture(): Device {
  const original = makeDemo("2026-11-11")[0];
  return {
    ...original,
    id: "NEVER-USE-USER-ID-IN-FILENAME",
    name: "사용자의 개인 별명",
    demo: false,
    serial: "PRIVATE-SERIAL-SECRET",
    price: 845123,
    profile: {
      storageGB: 256,
      batteryHealth: 87,
      grade: "fair",
      usage: "PRIVATE-USAGE",
      issues: "PRIVATE-ISSUE",
      resaleCondition: { level: "functional", details: "PRIVATE-DEFECT", repairCostWon: 31457 },
      resaleComparable: { priceWon: 91321, identityKey: "key", grade: "fair", checkedAt: "2026-11-10" },
      inputMethod: "receipt",
      preparation: ["backup"],
      checkedAt: "2026-11-10",
    },
    receipt: {
      name: "PRIVATE-RECEIPT-NAME",
      uri: "data:image/png;base64,PRIVATE-IMAGE-DATA",
      text: "PRIVATE-RAW-RECEIPT-TEXT",
      createdAt: "2026-11-10",
    },
    warranty: [{ ...original.warranty[0], note: "PRIVATE-WARRANTY-NOTE" }],
    repairs: [
      {
        id: "r",
        date: "2026-10-01",
        part: "PRIVATE-REPAIR-SYMPTOM",
        cost: 456789,
        note: "PRIVATE-REPAIR-NOTE",
        warrantyExpiry: "2027-10-01",
      },
    ],
    comparisons: [
      {
        id: "c",
        date: "2026-10-02",
        repair: 567891,
        replacement: 678912,
        resale: 789123,
        replacementType: "used",
        reason: "PRIVATE-COMPARISON-REASON",
        source: "PRIVATE-COMPARISON-SOURCE",
      },
    ],
  };
}

test("default summary contains structured saved facts without serial, money, free notes or raw proof", () => {
  const device = fixture();
  const before = structuredClone(device);
  const summary = buildDeviceSummary(device, {}, "2026-11-11");
  for (const secret of [
    device.serial,
    "845,123",
    "456,789",
    "567,891",
    "678,912",
    "789,123",
    "31,457",
    "PRIVATE-",
    "data:image/",
    device.id,
    device.name,
  ])
    assert.equal(summary.includes(secret), false, secret);
  assert.ok(summary.includes(device.model));
  assert.match(summary, /판매 전 하자.*일부 기능 이상/);
  assert.match(summary, /256GB/);
  assert.match(summary, /87%/);
  assert.match(summary, /수리 기록 1건/);
  assert.match(summary, /2026.10.01/);
  assert.match(summary, /\[x\].*사용자 체크/);
  assert.match(summary, /\[ \].*체크 기록 없음/);
  assert.match(summary, /사용자가 저장한 기록/);
  assert.deepEqual(device, before);
});
test("explicit privacy selections release only requested saved categories and never proof data", () => {
  const device = fixture();
  const serialOnly = buildDeviceSummary(device, { includeSerial: true });
  assert.ok(serialOnly.includes(device.serial));
  assert.equal(serialOnly.includes("845,123"), false);
  assert.equal(serialOnly.includes("PRIVATE-USAGE"), false);
  const amountsOnly = buildDeviceSummary(device, { includeAmounts: true });
  for (const amount of ["845,123", "456,789", "567,891", "678,912", "789,123"])
    assert.ok(amountsOnly.includes(amount), amount);
  assert.equal(amountsOnly.includes(device.serial), false);
  assert.equal(amountsOnly.includes("PRIVATE-COMPARISON-SOURCE"), false);
  assert.ok(amountsOnly.includes("31,457"));
  assert.equal(amountsOnly.includes("PRIVATE-DEFECT"), false);
  const notesOnly = buildDeviceSummary(device, { includeNotes: true });
  assert.ok(notesOnly.includes("PRIVATE-DEFECT"));
  assert.equal(notesOnly.includes("31,457"), false);
  const opted = buildDeviceSummary(device, {
    includeSerial: true,
    includeAmounts: true,
    includeNotes: true,
  });
  for (const note of [
    "PRIVATE-USAGE",
    "PRIVATE-ISSUE",
    "PRIVATE-WARRANTY-NOTE",
    "PRIVATE-REPAIR-SYMPTOM",
    "PRIVATE-REPAIR-NOTE",
    "PRIVATE-COMPARISON-REASON",
    "PRIVATE-COMPARISON-SOURCE",
  ])
    assert.ok(opted.includes(note), note);
  for (const never of [
    "91,321",
    "PRIVATE-RAW-RECEIPT-TEXT",
    "PRIVATE-IMAGE-DATA",
    "PRIVATE-RECEIPT-NAME",
    "data:image/",
  ])
    assert.equal(opted.includes(never), false, never);
});
test("unknown purchase fields stay unknown instead of displaying an invented free purchase", () => {
  const unknown = {
    ...fixture(),
    purchaseDate: "",
    purchaseDateUnknown: true,
    price: 0,
    purchasePriceUnknown: true,
  };
  const summary = buildDeviceSummary(unknown, { includeAmounts: true });
  assert.match(summary, /구매일: 알 수 없음/);
  assert.match(summary, /구매 금액: 알 수 없음/);
  assert.equal(summary.includes("구매 금액: 0원"), false);
  const free = buildDeviceSummary(
    { ...unknown, purchasePriceUnknown: false },
    { includeAmounts: true },
  );
  assert.match(free, /구매 금액: 0원/);
});
test("reconfirmation dates remain historical and never generate an active service claim", () => {
  const device = fixture();
  device.warranty[0] = {
    ...device.warranty[0],
    state: "needs-check",
    reconfirmationRequired: true,
    start: "2025-01-01",
    expiry: "2030-01-01",
    checkedAt: "2026-10-01",
  };
  const summary = buildDeviceSummary(device, {}, "2026-11-11");
  assert.match(summary, /이전 공식 확인 기록 · 재확인 필요/);
  assert.match(summary, /이전 시작일: 2025.01.01/);
  assert.match(summary, /이전 만료일: 2030.01.01/);
  assert.match(summary, /이전 확인일: 2026.10.01/);
  assert.equal(summary.includes("보증 기간 내"), false);
  assert.equal(summary.includes("무상 수리 가능"), false);
  assert.equal(summary.includes("일 남음"), false);
});
test("file names use a validated date only and no device identifier or path input", () => {
  assert.equal(
    deviceSummaryFilename("2026-11-11"),
    "carefolio-device-summary-2026-11-11.txt",
  );
  assert.throws(() => deviceSummaryFilename("../../unsafe"));
  assert.throws(() => buildDeviceSummary(fixture(), {}, "2026-02-31"));
});
test("a device without state or warranty records does not fabricate an inspection", () => {
  const device = {
    ...fixture(),
    profile: undefined,
    warranty: [],
    repairs: [],
    comparisons: [],
    receipt: undefined,
  };
  const summary = buildDeviceSummary(device);
  assert.match(summary, /상태 정보 기록 없음/);
  assert.match(summary, /저장된 보증 기록 없음/);
  assert.match(summary, /저장된 수리 기록 없음/);
  assert.equal(summary.includes("[x]"), false);
});

test("source URLs cannot bypass serial privacy through paths, credentials or query strings", () => {
  const device = fixture();
  for (const source of [
    `https://checkcoverage.apple.com/?serial=${device.serial}`,
    `https://vendor.example.com/${device.serial}?amount=845123`,
    `https://${device.serial}@vendor.example.com/lookup`,
  ]) {
    device.warranty[0].source = source;
    const summary = buildDeviceSummary(device, {}, "2026-11-11");
    assert.equal(summary.includes(device.serial), false);
    assert.equal(summary.includes("845123"), false);
    assert.equal(summary.includes("?serial"), false);
  }
});
