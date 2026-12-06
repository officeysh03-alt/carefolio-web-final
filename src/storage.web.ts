import { validateBackup, migrateLegacyEstimates, type AppData } from "./domain";
import {
  InvalidStoredRecordError,
  StorageConflictError,
} from "./storage-errors";
const DB = "carefolio-v1";
// Keep the snapshot outside AppData so existing backups and stores stay compatible.
let loaded = false;
let snapshot: string | null = null;
const fingerprint = (data: AppData | undefined | null) =>
  data == null ? null : JSON.stringify(data);
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("records");
    request.onblocked = () => {
      blocked = true;
      reject(new Error("다른 탭을 닫은 뒤 다시 열어 주세요."));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}
export async function loadData(): Promise<AppData | null> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction("records")
        .objectStore("records")
        .get("app");
      request.onsuccess = () => {
        try {
          const data = request.result as AppData | undefined;
          // Validate persisted records before React renders them. The validator's
          // returned backup settings are intentionally ignored: loading a local
          // store must keep the user's existing reminder preferences.
          if (data != null) validateBackup(data);
          snapshot = fingerprint(data);
          loaded = true;
          resolve(data == null ? null : migrateLegacyEstimates(data));
        } catch (error) {
          reject(new InvalidStoredRecordError(request.result, error));
        }
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
export async function saveData(data: AppData): Promise<void> {
  if (!loaded) throw new Error("기록을 먼저 불러온 뒤 저장해 주세요.");
  const expectedSnapshot = snapshot;
  const nextSnapshot = fingerprint(data);
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      const store = tx.objectStore("records");
      const request = store.get("app");
      let conflict = false;
      request.onsuccess = () => {
        // IndexedDB serializes readwrite transactions for this store. The check
        // and write therefore cannot interleave with another tab's save.
        if (fingerprint(request.result) !== expectedSnapshot) {
          conflict = true;
          tx.abort();
          return;
        }
        store.put(data, "app");
      };
      tx.oncomplete = () => {
        snapshot = nextSnapshot;
        resolve();
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(conflict ? new StorageConflictError() : tx.error);
    });
  } finally {
    db.close();
  }
}
