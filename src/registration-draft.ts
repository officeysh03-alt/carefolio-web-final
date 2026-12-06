import type { Brand, Category, Condition, Receipt } from "./domain";
import type { InputMethod } from "./intake";

export type RegistrationDraft = {
  step: 1 | 2;
  mode: "photo" | "text" | "label" | "manual";
  sourceKind: InputMethod;
  receipt?: Receipt;
  text: string;
  readFailed: boolean;
  paperIssue: string;
  paperFields?: { name: string; date: string; months: string };
  name: string;
  model: string;
  brand: Brand;
  category: Category;
  purchaseDate: string;
  purchaseDateUnknown: boolean;
  deliveryDate: string;
  store: string;
  price: string;
  purchasePriceUnknown: boolean;
  serial: string;
  country: string;
  condition: Condition;
  parseNote: string;
};

export type StoredRegistrationDraft = { id: string; draft: RegistrationDraft };
export type DraftWithRevision = StoredRegistrationDraft & { revision: number };

export class RegistrationDraftConflictError extends Error {
  constructor() {
    super(
      "다른 창에서 이 임시 입력을 변경하거나 삭제했어요. 현재 창의 입력을 확인해 주세요.",
    );
    this.name = "RegistrationDraftConflictError";
  }
}

type DraftBackend = {
  latest(): Promise<DraftWithRevision | null>;
  save(
    record: DraftWithRevision,
    expected: number,
  ): Promise<Receipt | undefined>;
  remove(id: string, expected: number): Promise<Receipt | undefined>;
  clear(): Promise<Receipt[]>;
};

// Reads, writes and removal must complete in invocation order. A failed write
// never advances the revision and must not prevent a retry from running.
export function createRegistrationDraftStore(backend: DraftBackend) {
  const revisions = new Map<string, number | "closed">();
  let pending = Promise.resolve();
  function run<T>(operation: () => Promise<T>) {
    const next = pending.then(operation);
    pending = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  function expected(id: string) {
    const revision = revisions.get(id);
    if (revision === "closed") throw new RegistrationDraftConflictError();
    return revision ?? 0;
  }
  return {
    loadRegistrationDraft: () =>
      run(async (): Promise<StoredRegistrationDraft | null> => {
        const row = await backend.latest();
        if (!row) return null;
        revisions.set(row.id, row.revision);
        return { id: row.id, draft: row.draft };
      }),
    saveRegistrationDraft: (record: StoredRegistrationDraft) =>
      run(async () => {
        const previous = expected(record.id);
        const revision = previous + 1;
        const removed = await backend.save({ ...record, revision }, previous);
        revisions.set(record.id, revision);
        return removed;
      }),
    clearRegistrationDraft: (id: string) =>
      run(async () => {
        if (revisions.get(id) === "closed") return;
        const removed = await backend.remove(id, expected(id));
        revisions.set(id, "closed");
        return removed;
      }),
    clearAllRegistrationDrafts: () =>
      run(async () => {
        const removed = await backend.clear();
        for (const id of revisions.keys()) revisions.set(id, "closed");
        return removed;
      }),
  };
}
