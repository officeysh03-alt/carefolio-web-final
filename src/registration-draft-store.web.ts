import {
  createRegistrationDraftStore,
  RegistrationDraftConflictError,
  type DraftWithRevision,
} from "./registration-draft";

type DraftRow = DraftWithRevision & { updated: number; hasFile: boolean };
let connection: Promise<IDBDatabase> | undefined;
let lastFile: { id: string; uri: string } | undefined;

function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("carefolio-registration-drafts", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("drafts", { keyPath: "id" }).createIndex(
          "updated",
          "updated",
        );
        db.createObjectStore("files");
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

// Keep reads and their dependent writes inside one IndexedDB transaction.
async function transaction<T>(
  mode: IDBTransactionMode,
  start: (
    tx: IDBTransaction,
    finish: (value: T) => void,
    abort: (error: Error) => void,
  ) => void,
): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["drafts", "files"], mode);
    let value: T;
    let failure: Error | undefined;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () =>
      reject(
        failure ??
          tx.error ??
          new Error("임시 입력 저장소를 사용할 수 없어요."),
      );
    const abort = (error: Error) => {
      failure = error;
      tx.abort();
    };
    start(
      tx,
      (result) => {
        value = result;
      },
      abort,
    );
  });
}

function change(
  id: string,
  expected: number,
  apply: (tx: IDBTransaction, previous?: DraftRow) => void,
) {
  return transaction<void>("readwrite", (tx, done, abort) => {
    const get = tx.objectStore("drafts").get(id);
    get.onsuccess = () => {
      const previous: DraftRow | undefined = get.result;
      if ((previous?.revision ?? 0) !== expected) {
        abort(new RegistrationDraftConflictError());
        return;
      }
      apply(tx, previous);
      done();
    };
  });
}

export const {
  loadRegistrationDraft,
  saveRegistrationDraft,
  clearRegistrationDraft,
  clearAllRegistrationDrafts,
} = createRegistrationDraftStore({
  async latest() {
    const row = await transaction<DraftWithRevision | null>(
      "readonly",
      (tx, done, abort) => {
        const latest = tx
          .objectStore("drafts")
          .index("updated")
          .openCursor(null, "prev");
        latest.onsuccess = () => {
          const row: DraftRow | undefined = latest.result?.value;
          if (!row) {
            done(null);
            return;
          }
          const { id, revision, draft } = row;
          if (!row.hasFile) {
            done({ id, revision, draft });
            return;
          }
          const file = tx.objectStore("files").get(id);
          file.onsuccess = () => {
            if (!draft.receipt || typeof file.result !== "string") {
              abort(new Error("임시 입력의 첨부 파일을 불러오지 못했어요."));
              return;
            }
            done({
              id,
              revision,
              draft: {
                ...draft,
                receipt: { ...draft.receipt, uri: file.result },
              },
            });
          };
        };
      },
    );
    const uri = row?.draft.receipt?.uri;
    lastFile = row && uri ? { id: row.id, uri } : undefined;
    return row;
  },
  async save({ id, revision, draft }, expected) {
    const receipt = draft.receipt;
    const uri = receipt?.uri;
    await change(id, expected, (tx, previous) => {
      const value: DraftRow = {
        id,
        revision,
        updated: Date.now(),
        hasFile: !!uri,
        draft: receipt
          ? { ...draft, receipt: { ...receipt, uri: undefined } }
          : draft,
      };
      tx.objectStore("drafts").put(value);
      if (!uri) {
        if (previous?.hasFile) tx.objectStore("files").delete(id);
      } else if (
        !previous?.hasFile ||
        lastFile?.id !== id ||
        lastFile.uri !== uri
      ) {
        tx.objectStore("files").put(uri, id);
      }
    });
    lastFile = uri ? { id, uri } : undefined;
    return undefined;
  },
  async remove(id, expected) {
    await change(id, expected, (tx) => {
      tx.objectStore("drafts").delete(id);
      tx.objectStore("files").delete(id);
    });
    if (lastFile?.id === id) lastFile = undefined;
    return undefined;
  },
  async clear() {
    await transaction<void>("readwrite", (tx, done) => {
      tx.objectStore("drafts").clear();
      tx.objectStore("files").clear();
      done();
    });
    lastFile = undefined;
    return [];
  },
});
