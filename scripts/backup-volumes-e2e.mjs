import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { launchBrowser } from "./browser-runtime.mjs";
import { defaultSettings, makeDemo } from "../src/domain.ts";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [],
  errors = [];
const button = (page, name) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const done = (text) => {
  checks.push(text);
  console.log("PASS", text);
};
const imageLength = 8 * 1024 * 1024;
async function visit() {
  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.on("pageerror", (err) => errors.push(err.message));
  return page;
}
async function select(page, files) {
  const choosing = page.waitForEvent("filechooser");
  await button(page, "백업 파일 가져오기").click();
  await (await choosing).setFiles(files);
}
try {
  const source = await visit();
  await source.goto(origin);
  await button(source, "설정").waitFor();
  await source.evaluate(
    async ({ sample, settings, size }) => {
      const uri = "data:image/png;base64," + "A".repeat(size);
      const data = {
        version: 1,
        seeded: true,
        settings,
        devices: Array.from({ length: 7 }, (_, i) => ({
          ...sample,
          demo: false,
          id: "large-backup-" + i,
          name: "가상 기기 " + i,
          receipt: { ...sample.receipt, uri },
        })),
      };
      await new Promise((resolve, reject) => {
        const req = indexedDB.open("carefolio-v1", 1);
        req.onsuccess = () => {
          const tx = req.result.transaction("records", "readwrite");
          tx.objectStore("records").put(data, "app");
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    },
    {
      sample: makeDemo()[0],
      settings: { ...defaultSettings, leadDays: [7, 1] },
      size: imageLength,
    },
  );
  await source.reload();
  await button(source, "설정").click();
  await button(source, "백업 파일 내보내기").click();
  await source.getByText("분할 백업 2개", { exact: true }).waitFor();
  const paths = [];
  const ids = [];
  for (let i = 1; i <= 2; i++) {
    const next = source.waitForEvent("download");
    await button(source, new RegExp("^" + i + "번 파일 저장")).click();
    const download = await next;
    const path = await download.path();
    const raw = await readFile(path);
    assert.ok(raw.byteLength <= 50 * 1024 * 1024);
    const part = JSON.parse(raw.toString("utf8"));
    assert.equal(part.carefolioVolume.index, i);
    assert.equal(part.carefolioVolume.total, 2);
    for (const d of part.devices) {
      assert.equal(
        d.receipt.uri.length,
        imageLength + "data:image/png;base64,".length,
      );
      ids.push(d.id);
    }
    paths.push(path);
  }
  assert.equal(new Set(ids).size, 7);
  done(
    "56 MiB of synthetic image data downloads as two individually restorable JSON files",
  );

  const target = await visit();
  await target.goto(origin);
  await button(target, "설정").click();
  await select(target, paths[1]);
  await target.getByText(/분할 백업 2\/2번/).waitFor();
  assert.equal(await button(target, "전체 교체").count(), 0);
  await button(target, "취소").click();
  done(
    "a later volume alone offers merge only and leaves data untouched when cancelled",
  );

  await select(target, [...paths].reverse());
  await button(target, "전체 교체").click();
  const acknowledge = target.getByRole("switch", {
    name: "삭제·덮어쓸 기록 확인",
  });
  if (await acknowledge.count()) await acknowledge.click();
  await button(target, "복원하기").click();
  await target
    .getByText("백업 파일로 복원할까요?", { exact: true })
    .waitFor({ state: "hidden" });
  await target.reload();
  await button(target, "설정").waitFor();
  const snapshot = await target.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("carefolio-v1", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result
            .transaction("records")
            .objectStore("records")
            .get("app");
          get.onsuccess = () => {
            open.result.close();
            resolve({
              ids: get.result.devices.map((d) => d.id),
              sizes: get.result.devices.map((d) => d.receipt.uri.length),
              leadDays: get.result.settings.leadDays,
            });
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
  assert.deepEqual(snapshot.ids, ids);
  assert.deepEqual(snapshot.leadDays, [7, 1]);
  assert.ok(
    snapshot.sizes.every(
      (n) => n === imageLength + "data:image/png;base64,".length,
    ),
  );
  done(
    "selecting the complete set in reverse order restores all seven images and reminder days after reload",
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/backup-volumes-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await browser.close();
}
