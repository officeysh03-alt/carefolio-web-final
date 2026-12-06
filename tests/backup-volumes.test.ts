import { test } from "node:test";
import assert from "node:assert/strict";
import {
  combineBackupFiles,
  encodeBackupFile,
  MAX_BACKUP_BYTES,
  planBackup,
  readBackupFile,
} from "../src/backup-volumes.ts";
import {
  defaultSettings,
  makeDemo,
  mergeBackup,
  validateBackup,
  type AppData,
} from "../src/domain.ts";

function fixture(size = 800): AppData {
  const sample = makeDemo("2026-11-19")[0];
  return {
    version: 1,
    seeded: true,
    settings: { ...defaultSettings, leadDays: [7, 1] },
    devices: Array.from({ length: 5 }, (_, i) => ({
      ...sample,
      id: "device-" + i,
      store: '가상"상점',
      receipt: {
        ...sample.receipt!,
        name: "가상 사진",
        uri: "data:image/png;base64," + "A".repeat(size),
      },
    })),
    referencePrices: [
      {
        id: "orphan-price",
        model: "Other",
        storageGB: 256,
        grade: "fair",
        kind: "listing",
        price: 1000,
        source: "가상 상점",
        sourceUrl: "https://example.com/other",
        observedAt: "2026-11-19",
      },
    ],
  };
}
const onDisk = (file: Parameters<typeof encodeBackupFile>[0]) =>
  readBackupFile(JSON.parse(encodeBackupFile(file)));
test("standalone receipt photos survive split backups, conflicts and repeated restores", () => {
  const data = fixture();
  const photo = {
    id: "photo-1",
    name: "keyboard.png",
    mime: "image/png",
    createdAt: "2025-01-31",
    uri: "data:image/png;base64," + "A".repeat(800),
  };
  data.devices = [];
  data.referencePrices = [];
  data.receiptPhotos = [
    photo,
    {
      ...photo,
      id: "photo-2",
      productName: "키보드",
      purchaseDate: "2025-01-31",
      warrantyMonths: 12,
    },
  ];
  const files = planBackup(data, "archive", 1450).map(onDisk);
  // A valid local date can be ahead of the clock after a timezone change.
  assert.doesNotThrow(() =>
    validateBackup({
      ...data,
      receiptPhotos: [{ ...photo, purchaseDate: "2100-01-01" }],
    }),
  );
  assert.equal(files.length, 2);
  assert.deepEqual(
    combineBackupFiles(files.reverse()).data.receiptPhotos,
    data.receiptPhotos,
  );
  const merged = mergeBackup(
    { ...data, receiptPhotos: [{ ...photo, name: "수정.png" }] },
    data,
  );
  assert.equal(merged.photosAdded, 2);
  assert.equal(merged.data.receiptPhotos?.length, 3);
  assert.equal(mergeBackup(merged.data, data).photosSkipped, 2);
  assert.throws(
    () => validateBackup({ ...data, receiptPhotos: [photo, photo] }),
    /사진/,
  );
  for (const bad of [
    { uri: "https://example.com/elsewhere" },
    { purchaseDate: "2025-02-31" },
    { warrantyMonths: -1 },
  ])
    assert.throws(
      () => validateBackup({ ...data, receiptPhotos: [{ ...photo, ...bad }] }),
      /사진/,
    );
});
test("PDF receipts keep their original bytes, MIME type, and OCR text through backup and restore", () => {
  const data = fixture();
  const uri =
    "data:application/pdf;base64," +
    Buffer.from("%PDF-1.7\nexample").toString("base64");
  data.devices[0].receipt = {
    name: "sample.pdf",
    mime: "application/pdf",
    kind: "receipt",
    uri,
    text: "합계 1,200원",
    createdAt: "2026-11-19",
  };
  const restored = combineBackupFiles(planBackup(data, "mix").map(onDisk)).data;
  assert.deepEqual(restored.devices[0].receipt, data.devices[0].receipt);
  assert.equal(restored.devices[1].receipt?.uri, data.devices[1].receipt?.uri);
  data.devices[0].receipt.uri = "data:text/html;base64,QQ==";
  assert.throws(() => validateBackup(data), /첨부 파일/);
});
test("native HEIC/HEIF photo backups remain portable and archive Base64 padding is validated", () => {
  const data = fixture();
  for (const encoding of ["image/heic", "image/heif"]) {
    const native = {
      id: "photo-native",
      name: "영수증.heic",
      mime: encoding,
      createdAt: "2025-03-01",
      uri: `data:${encoding};base64,AAE=`,
    };
    data.receiptPhotos = [native];
    data.devices[0].receipt = native;
    assert.deepEqual(
      readBackupFile(JSON.parse(encodeBackupFile({ data }))).data.receiptPhotos,
      [native],
    );
    for (const invalid of [
      "=",
      "AA",
      "==AA",
      "AA=A",
      "====",
      "AAA===",
      "AAF=",
      "AB==",
    ]) {
      assert.throws(
        () =>
          validateBackup({
            ...data,
            receiptPhotos: [
              { ...native, uri: `data:${encoding};base64,${invalid}` },
            ],
          }),
        /사진/,
      );
    }
  }
});
test("exact UTF-8 limit preserves old single-file format; one byte less creates bounded complete volumes", () => {
  const data = fixture();
  const exact = Buffer.byteLength(JSON.stringify(data));
  assert.deepEqual(planBackup(data, "example", exact), [{ data }]);
  const files = planBackup(data, "example", exact - 1);
  assert.ok(files.length > 1);
  assert.ok(
    files.every((f) => Buffer.byteLength(encodeBackupFile(f)) <= exact - 1),
  );
  const restored = combineBackupFiles(files.map(onDisk).reverse());
  assert.deepEqual(restored.data, validateBackup(data));
  assert.equal(restored.volume, undefined);
});
test("a multi-photo library larger than 50 MiB exports without losing photos, standalone prices, or settings", () => {
  const data = fixture(11 * 1024 * 1024);
  const parts = planBackup(data, "photos");
  assert.equal(parts.length, 2);
  for (const file of parts)
    assert.ok(Buffer.byteLength(encodeBackupFile(file)) <= MAX_BACKUP_BYTES);
  const restored = parts.map(onDisk);
  assert.deepEqual(combineBackupFiles(restored).data, validateBackup(data));
  const manual = restored
    .slice(1)
    .reduce((acc, f) => mergeBackup(acc, f.data).data, restored[0].data);
  assert.deepEqual(manual, validateBackup(data));
});
test("mixed sets, gaps, duplicates and invalid volume metadata cannot produce a full restore", () => {
  const data = fixture();
  const max = Math.ceil(Buffer.byteLength(JSON.stringify(data)) / 2);
  const files = planBackup(data, "one", max).map(onDisk);
  assert.ok(files.length >= 3);
  assert.throws(() => combineBackupFiles(files.slice(1)), /빠졌거나/);
  assert.throws(
    () => combineBackupFiles([files[0], ...files.slice(0, -1)]),
    /중복/,
  );
  const other = planBackup(data, "two", max).map(onDisk);
  assert.throws(
    () => combineBackupFiles([files[0], ...other.slice(1)]),
    /동일한/,
  );
  assert.throws(
    () =>
      readBackupFile({
        ...data,
        carefolioVolume: { set: "one", index: 0, total: 3 },
      }),
    /번호/,
  );
  assert.deepEqual(combineBackupFiles([files[1]]), files[1]);
  assert.throws(
    () =>
      readBackupFile({
        ...data,
        carefolioVolume: { set: "one", index: 1, total: 12001 },
      }),
    /번호/,
  );
  assert.throws(() => planBackup(data, "one", 250), /개별 기록/);
});
