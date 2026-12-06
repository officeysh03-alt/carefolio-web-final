import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultSettings, makeDemo, validateBackup } from "../src/domain.ts";
import {
  defaultProfile,
  preparationSteps,
  validateProfile,
} from "../src/profile.ts";

test("optional values remain unknown and valid profile defaults do not invent measurements", () => {
  assert.equal(validateProfile(defaultProfile), true);
  assert.equal(defaultProfile.storageGB, undefined);
  assert.equal(defaultProfile.batteryHealth, undefined);
  assert.equal(defaultProfile.checkedAt, undefined);
  assert.equal(
    validateProfile({ ...defaultProfile, preparation: undefined }),
    true,
  );
});

test("capacity uses integer bounds and battery includes zero, decimal and 100 percent", () => {
  for (const storageGB of [1, 128, 16384])
    assert.equal(validateProfile({ ...defaultProfile, storageGB }), true);
  for (const storageGB of [0, -1, 1.5, 16385, NaN, Infinity, "128", null])
    assert.equal(validateProfile({ ...defaultProfile, storageGB }), false);
  for (const batteryHealth of [0, 0.5, 87.5, 100])
    assert.equal(validateProfile({ ...defaultProfile, batteryHealth }), true);
  for (const batteryHealth of [-1, 100.01, NaN, Infinity, "87", null])
    assert.equal(validateProfile({ ...defaultProfile, batteryHealth }), false);
});

test("usage and issues retain their independent length bounds", () => {
  assert.equal(
    validateProfile({
      ...defaultProfile,
      usage: "가".repeat(500),
      issues: "나".repeat(1000),
    }),
    true,
  );
  assert.equal(
    validateProfile({ ...defaultProfile, usage: "가".repeat(501) }),
    false,
  );
  assert.equal(
    validateProfile({ ...defaultProfile, issues: "나".repeat(1001) }),
    false,
  );
  assert.equal(validateProfile({ ...defaultProfile, usage: null }), false);
  assert.equal(validateProfile({ ...defaultProfile, issues: 1 }), false);
});

test("all supported grades, input methods and real dates pass; impossible dates do not", () => {
  for (const grade of ["good", "fair", "damaged", "unknown"])
    assert.equal(validateProfile({ ...defaultProfile, grade }), true);
  for (const inputMethod of ["receipt", "order", "label", "manual"])
    assert.equal(validateProfile({ ...defaultProfile, inputMethod }), true);
  for (const checkedAt of ["2024-02-29", "2026-11-11"])
    assert.equal(validateProfile({ ...defaultProfile, checkedAt }), true);
  for (const checkedAt of [
    "2026-02-29",
    "2026-11-31",
    "11/11/2026",
    "",
    null,
    ["2026-11-11"],
  ])
    assert.equal(validateProfile({ ...defaultProfile, checkedAt }), false);
  assert.equal(
    validateProfile({ ...defaultProfile, grade: "excellent" }),
    false,
  );
  assert.equal(
    validateProfile({ ...defaultProfile, inputMethod: "camera" }),
    false,
  );
});

test("checklist accepts only known unique step IDs without executing any action", () => {
  assert.equal(
    validateProfile({
      ...defaultProfile,
      preparation: preparationSteps.map((step) => step.id),
    }),
    true,
  );
  for (const preparation of [
    ["backup", "backup"],
    ["erase-everything"],
    [null],
    "backup",
    null,
  ])
    assert.equal(validateProfile({ ...defaultProfile, preparation }), false);
});

test("malformed root values are rejected without throwing", () => {
  for (const input of [
    null,
    undefined,
    [],
    "profile",
    0,
    false,
    {},
    { grade: "unknown" },
  ])
    assert.equal(validateProfile(input), false);
});

test("resale checks keep unreviewed, no defect, and reported defects distinct", () => {
  assert.equal(defaultProfile.resaleCondition, undefined);
  const valid = (resaleCondition: unknown) =>
    validateProfile({ ...defaultProfile, resaleCondition });
  assert.ok(valid(undefined));
  assert.ok(valid({ level: "none" }));
  for (const level of ["cosmetic", "functional", "broken"]) {
    assert.ok(valid({ level }));
    assert.ok(valid({ level, details: "가".repeat(500), repairCostWon: 0 }));
    assert.ok(valid({ level, repairCostWon: 1e10 }));
  }
  for (const value of [
    null,
    [],
    {},
    { level: "unchecked" },
    { level: "__proto__" },
    { level: "none", repairCostWon: 0 },
    { level: "none", details: "긁힘" },
    { level: "broken", details: null },
    { level: "cosmetic", details: "가".repeat(501) },
    ...[-1, 1.5, 1e10 + 1, NaN, "3000", null].map((repairCostWon) => ({
      level: "functional",
      repairCostWon,
    })),
  ])
    assert.equal(valid(value), false);
});

test("manually confirmed resale comparisons use an identity, a grade, valid date and positive won amount", () => {
  const record = {
    identityKey: "Logitech|MX Keys S|keyboard",
    grade: "good",
    priceWon: 100000,
    checkedAt: "2026-12-02",
  };
  const valid = (resaleComparable: unknown) =>
    validateProfile({ ...defaultProfile, resaleComparable });
  assert.ok(valid(record));
  assert.ok(valid({ ...record, priceWon: 1 }));
  assert.ok(valid({ ...record, priceWon: 1e9 }));
  for (const value of [
    null,
    [],
    {},
    { ...record, grade: "invalid" },
    { ...record, identityKey: " " },
    { ...record, identityKey: "가".repeat(321) },
    { ...record, checkedAt: "2026-02-30" },
    ...[0, -1, 1e9 + 1, "35000", 1.5].map((priceWon) => ({
      ...record,
      priceWon,
    })),
  ])
    assert.equal(valid(value), false);
});

test("backup restores resale inputs independently of legacy free-form issue notes", () => {
  const device = makeDemo("2026-12-02")[0];
  const profile = {
    ...defaultProfile,
    issues: "이전 증상 기록",
    resaleCondition: {
      level: "functional" as const,
      details: "왼쪽 버튼 간헐적 오작동",
      repairCostWon: 35000,
    },
    resaleComparable: {
      identityKey: "demo-comparable",
      grade: "fair" as const,
      priceWon: 70000,
      checkedAt: "2026-12-02",
    },
  };
  const backup = {
    version: 1,
    devices: [{ ...device, profile }],
    settings: defaultSettings,
  };
  assert.deepEqual(
    validateBackup(JSON.parse(JSON.stringify(backup))).devices[0].profile,
    profile,
  );
  const legacy = {
    ...backup,
    devices: [
      { ...device, profile: { ...defaultProfile, issues: "이전 증상 기록" } },
    ],
  };
  assert.equal(
    validateBackup(legacy).devices[0].profile?.resaleCondition,
    undefined,
  );
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [
        {
          ...device,
          profile: { ...profile, resaleCondition: { level: "wrong" } },
        },
      ],
    }),
  );
});
