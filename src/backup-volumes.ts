import { validateBackup, type AppData } from "./domain.ts";

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
export const MAX_BATCH_BYTES = 256 * 1024 * 1024;
const maxParts = 12_000;
export type Volume = { set: string; index: number; total: number };
export type BackupFile = { data: AppData; volume?: Volume };

const bytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).byteLength;
const encode = ({ data, volume }: BackupFile) =>
  JSON.stringify(volume ? { ...data, carefolioVolume: volume } : data);
export { encode as encodeBackupFile };

export function planBackup(
  data: AppData,
  set: string,
  limit = MAX_BACKUP_BYTES,
): BackupFile[] {
  const empty = (): AppData => ({
    ...data,
    devices: [],
    ...(data.referencePrices ? { referencePrices: [] } : {}),
    ...(data.receiptPhotos ? { receiptPhotos: [] } : {}),
  });
  const base = bytes(empty());
  // Count each serialized record once; an export never needs a string for the entire library.
  const deviceSizes = data.devices.map(bytes);
  const priceSizes = (data.referencePrices ?? []).map(bytes);
  const photoSizes = (data.receiptPhotos ?? []).map(bytes);
  const arrayBytes = (sizes: number[]) =>
    sizes.reduce((sum, n) => sum + n, 0) + Math.max(0, sizes.length - 1);
  if (
    base +
      arrayBytes(deviceSizes) +
      arrayBytes(priceSizes) +
      arrayBytes(photoSizes) <=
    limit
  )
    return [{ data }];
  const header = bytes({
    ...empty(),
    carefolioVolume: { set, index: maxParts, total: maxParts },
  });
  const parts: AppData[] = [empty()];
  let current = parts[0];
  let used = header;
  function place<T>(
    field: "devices" | "referencePrices" | "receiptPhotos",
    records: T[],
    sizes: number[],
  ) {
    records.forEach((record, i) => {
      const n = sizes[i];
      if (header + n > limit)
        throw new Error(
          "개별 기록 하나가 백업 파일 용량 한도를 초과해요. 현재 기록은 그대로 보관됩니다.",
        );
      if (used + n + (current[field]!.length ? 1 : 0) > limit) {
        if (parts.length >= maxParts)
          throw new Error(
            "분할 백업 한 묶음은 최대 12,000개 파일까지 만들 수 있어요.",
          );
        current = empty();
        parts.push(current);
        used = header;
      }
      const items = current[field] as T[];
      used += n + (items.length ? 1 : 0);
      items.push(record);
    });
  }
  place("devices", data.devices, deviceSizes);
  place("referencePrices", data.referencePrices ?? [], priceSizes);
  place("receiptPhotos", data.receiptPhotos ?? [], photoSizes);
  return parts.map((part, i) => ({
    data: part,
    volume: { set, index: i + 1, total: parts.length },
  }));
}

export function readBackupFile(raw: unknown): BackupFile {
  const data = validateBackup(raw);
  const v = (raw as { carefolioVolume?: Volume }).carefolioVolume;
  if (v === undefined) return { data };
  if (
    !v ||
    typeof v.set !== "string" ||
    !/^[A-Za-z0-9-]{1,80}$/.test(v.set) ||
    !Number.isInteger(v.index) ||
    !Number.isSafeInteger(v.total) ||
    v.total < 2 ||
    v.total > maxParts ||
    v.index < 1 ||
    v.index > v.total
  )
    throw new Error("분할 백업의 파일 번호를 확인할 수 없어요.");
  return { data, volume: { set: v.set, index: v.index, total: v.total } };
}

export function combineBackupFiles(files: BackupFile[]): BackupFile {
  if (files.length === 1) return files[0];
  const first = files[0]?.volume;
  if (
    !first ||
    files.some(
      ({ volume }) => volume?.set !== first.set || volume.total !== first.total,
    )
  )
    throw new Error("동일한 분할 백업 묶음의 파일만 선택해 주세요.");
  if (
    files.length !== first.total ||
    new Set(files.map((f) => f.volume!.index)).size !== first.total
  )
    throw new Error(
      "분할 백업 파일이 빠졌거나 중복됐어요. 모든 번호를 한 번씩 선택해 주세요.",
    );
  const ordered = [...files].sort((a, b) => a.volume!.index - b.volume!.index);
  const basis = ordered[0].data;
  const prices = ordered.flatMap(({ data }) => data.referencePrices ?? []);
  const photos = ordered.flatMap(({ data }) => data.receiptPhotos ?? []);
  if (
    ordered.some(
      ({ data }) =>
        JSON.stringify(data.settings) !== JSON.stringify(basis.settings) ||
        data.seeded !== basis.seeded,
    )
  )
    throw new Error("분할 백업의 설정이 서로 달라 복원할 수 없어요.");
  return {
    data: validateBackup({
      ...basis,
      devices: ordered.flatMap((f) => f.data.devices),
      ...(basis.referencePrices || prices.length
        ? { referencePrices: prices }
        : {}),
      ...(basis.receiptPhotos || photos.length
        ? { receiptPhotos: photos }
        : {}),
    }),
  };
}
