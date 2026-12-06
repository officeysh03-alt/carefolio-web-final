import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createRegistrationDraftStore,
  RegistrationDraftConflictError,
  type DraftWithRevision,
  type RegistrationDraft,
} from "../src/registration-draft.ts";

const form: RegistrationDraft = {
  step: 2, mode: "manual", sourceKind: "manual", name: "", model: "",
  brand: "기타", category: "other", country: "대한민국", condition: "new",
  purchaseDate: "", purchaseDateUnknown: false, deliveryDate: "", price: "",
  purchasePriceUnknown: false, serial: "", store: "", text: "", parseNote: "",
  readFailed: false, paperIssue: "",
};

function storage() {
  const rows = new Map<string, DraftWithRevision>();
  function check(id: string, expected: number) {
    if ((rows.get(id)?.revision ?? 0) !== expected) throw new RegistrationDraftConflictError();
  }
  return {
    async latest() { return [...rows.values()].at(-1) ?? null; },
    async save(record: DraftWithRevision, expected: number) {
      check(record.id, expected);
      rows.delete(record.id);
      rows.set(record.id, record);
      return undefined;
    },
    async remove(id: string, expected: number) {
      check(id, expected);
      rows.delete(id);
      return undefined;
    },
    async clear() { rows.clear(); return []; },
  };
}

test("closing immediately waits for edits in order and deletion cannot revive the same draft", async () => {
  const tab = createRegistrationDraftStore(storage());
  const save = (name: string) => tab.saveRegistrationDraft({ id: "draft", draft: { ...form, name } });
  const first = save("초");
  const last = save("초안");
  const resumed = tab.loadRegistrationDraft();
  await Promise.all([first, last]);
  assert.equal((await resumed)?.draft.name, "초안");
  const removed = tab.clearRegistrationDraft("draft");
  const late = save("늦은 입력");
  await removed;
  await assert.rejects(late, RegistrationDraftConflictError);
  assert.equal(await tab.loadRegistrationDraft(), null);
});

test("a different tab cannot replace or delete a newer draft and cannot resurrect a completed one", async () => {
  const db = storage();
  const a = createRegistrationDraftStore(db), b = createRegistrationDraftStore(db);
  await a.saveRegistrationDraft({ id: "a", draft: form });
  const old = (await b.loadRegistrationDraft())!;
  await a.saveRegistrationDraft({ id: "a", draft: { ...form, name: "새 이름" } });
  await assert.rejects(b.saveRegistrationDraft(old), RegistrationDraftConflictError);
  await assert.rejects(b.clearRegistrationDraft(old.id), RegistrationDraftConflictError);
  const current = (await b.loadRegistrationDraft())!;
  assert.equal(current.draft.name, "새 이름");
  await a.clearRegistrationDraft("a");
  await assert.rejects(b.saveRegistrationDraft(current), RegistrationDraftConflictError);
  assert.equal(await a.loadRegistrationDraft(), null);
});

test("saving an independent draft and finishing another keeps it recoverable; failed writes permit retry", async () => {
  const db = storage();
  const save = db.save;
  let fail = true;
  const a = createRegistrationDraftStore({
    ...db, async save(record, revision) {
      if (fail) { fail = false; throw new Error("저장 공간 부족"); }
      return save(record, revision);
    },
  });
  const b = createRegistrationDraftStore(db);
  const value = { id: "a", draft: { ...form, name: "첫 번째 창" } };
  await assert.rejects(a.saveRegistrationDraft(value));
  assert.equal(await b.loadRegistrationDraft(), null);
  await a.saveRegistrationDraft(value);
  await b.saveRegistrationDraft({ id: "b", draft: form });
  await b.clearRegistrationDraft("b");
  assert.deepEqual(await b.loadRegistrationDraft(), value);
  await a.clearAllRegistrationDrafts();
  assert.equal(await b.loadRegistrationDraft(), null);
  await assert.rejects(b.saveRegistrationDraft(value), RegistrationDraftConflictError);
});
