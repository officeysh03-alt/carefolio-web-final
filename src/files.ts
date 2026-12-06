import { calendarContent } from "./domain";
import {
  planBackup,
  combineBackupFiles,
  encodeBackupFile,
  readBackupFile,
  MAX_BACKUP_BYTES,
  MAX_BATCH_BYTES,
  type BackupFile,
} from "./backup-volumes";
import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { File, Directory, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import {
  today,
  uid,
  reminderEvents,
  type Receipt,
  type AppData,
} from "./domain";
export async function pickReceipt(
  camera = false,
  allowPdf = true,
): Promise<Receipt | undefined> {
  if (Platform.OS === "web") {
    const types = ["image/jpeg", "image/png", "image/webp"];
    if (allowPdf) types.push("application/pdf");
    const result = await DocumentPicker.getDocumentAsync({
      type: types,
      base64: false,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    try {
      const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
      const pdf =
        allowPdf &&
        (blob.type === "application/pdf" ||
          ((!blob.type || blob.type === "application/octet-stream") &&
            /\.pdf$/i.test(asset.name)));
      const mime = pdf ? "application/pdf" : blob.type;
      if (!types.includes(mime))
        throw new Error(
          allowPdf
            ? "PDF, JPG, PNG, WEBP 파일을 선택해 주세요."
            : "JPG, PNG, WEBP 형식의 사진을 선택해 주세요.",
        );
      if (blob.size > 8 * 1024 * 1024)
        throw new Error(
          pdf
            ? "8MB 이하의 PDF를 선택해 주세요."
            : "8MB 이하의 이미지를 선택해 주세요.",
        );
      if (pdf && !(await blob.slice(0, 1024).text()).includes("%PDF-"))
        throw new Error(
          "PDF 파일의 내용을 확인할 수 없어요. 원본 파일을 다시 선택해 주세요.",
        );
      const unreadableImage =
        "이미지를 열 수 없어요. JPG, PNG, WEBP 원본 사진을 다시 선택해 주세요.";
      if (!pdf) {
        const signature = String.fromCharCode(
          ...new Uint8Array(await blob.slice(0, 12).arrayBuffer()),
        );
        const matchesFormat =
          (mime === "image/jpeg" && signature.startsWith("\xFF\xD8\xFF")) ||
          (mime === "image/png" && signature.startsWith("\x89PNG\r\n\x1A\n")) ||
          (mime === "image/webp" && signature.startsWith("RIFF") && signature.slice(8) === "WEBP");
        if (!matchesFormat) throw new Error(unreadableImage);
      }
      const uri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () =>
          reject(new Error("파일을 읽을 수 없어요. 다시 선택해 주세요."));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(
          blob.type === mime ? blob : blob.slice(0, blob.size, mime),
        );
      });
      if (!pdf) {
        const image = new Image();
        image.src = uri;
        try {
          await image.decode();
        } catch {
          throw new Error(unreadableImage);
        }
      }
      return { name: asset.name, uri, mime, createdAt: today() };
    } finally {
      if (asset.uri.startsWith("blob:")) URL.revokeObjectURL(asset.uri);
    }
  }
  if (camera) {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted)
      throw new Error("카메라 권한을 허용하거나 사진 선택을 이용해 주세요.");
  }
  const result = await (camera
    ? ImagePicker.launchCameraAsync({ quality: 0.8 })
    : ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      }));
  if (result.canceled) return;
  const asset = result.assets[0];
  if (asset.fileSize && asset.fileSize > 8 * 1024 * 1024)
    throw new Error("8MB 이하의 이미지를 선택해 주세요.");
  const dir = new Directory(Paths.document, "receipts");
  dir.create({ idempotent: true, intermediates: true });
  const target = new File(dir, `${uid()}.jpg`);
  new File(asset.uri).copy(target);
  return {
    name: asset.fileName ?? "영수증 사진.jpg",
    uri: target.uri,
    mime: asset.mimeType ?? "image/jpeg",
    createdAt: today(),
  };
}
export async function deleteReceipt(receipt?: Receipt) {
  if (Platform.OS !== "web" && receipt?.uri?.startsWith("file:")) {
    const file = new File(receipt.uri);
    if (file.exists) file.delete();
  }
}
export async function exportReceiptOriginal(receipt: Receipt) {
  const uri = receipt.uri;
  if (!uri) throw new Error("내보낼 영수증 원본이 없어요.");
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(await (await fetch(uri)).blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = receipt.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return;
  }
  if (!(await Sharing.isAvailableAsync()))
    throw new Error("이 기기에서는 파일 공유를 사용할 수 없어요.");
  // Native backups restored from another device carry the original as a data URI.
  if (uri.startsWith("data:")) {
    const comma = uri.indexOf(",");
    const mime = uri.slice(5, uri.indexOf(";"));
    const file = new File(
      Paths.cache,
      `${uid()}.${mime === "image/jpeg" ? "jpg" : mime.split("/")[1]}`,
    );
    file.write(uri.slice(comma + 1), { encoding: "base64" });
    await Sharing.shareAsync(file.uri, { mimeType: mime });
  } else {
    await Sharing.shareAsync(uri, { mimeType: receipt.mime });
  }
}
export async function exportText(
  name: string,
  content: string,
  mime = "application/json",
) {
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } else {
    const f = new File(Paths.cache, name);
    f.write(content);
    if (await Sharing.isAvailableAsync())
      await Sharing.shareAsync(f.uri, { mimeType: mime });
    else throw new Error("이 기기에서는 파일 공유를 사용할 수 없어요.");
  }
}
export async function exportBackup(data: AppData) {
  async function portable<T extends Receipt>(receipt: T): Promise<T> {
    if (!receipt.uri?.startsWith("file:")) return receipt;
    const base64 = await new File(receipt.uri).base64();
    return {
      ...receipt,
      uri: `data:${receipt.mime ?? "image/jpeg"};base64,${base64}`,
    };
  }
  const devices = await Promise.all(
    data.devices.map(async (d) =>
      d.receipt ? { ...d, receipt: await portable(d.receipt) } : d,
    ),
  );
  const receiptPhotos =
    data.receiptPhotos && (await Promise.all(data.receiptPhotos.map(portable)));
  const parts = planBackup(
    { ...data, devices, ...(receiptPhotos ? { receiptPhotos } : {}) },
    uid(),
  );
  if (parts.length > 1) return parts;
  await downloadBackupPart(parts[0]);
}
export function downloadBackupPart(file: BackupFile) {
  const v = file.volume;
  const name = v
    ? `carefolio-backup-${v.set}-${v.index}-of-${v.total}.json`
    : `carefolio-backup-${today()}.json`;
  return exportText(name, encodeBackupFile(file));
}
export async function importBackup(): Promise<BackupFile | undefined> {
  const result = await DocumentPicker.getDocumentAsync({
    type:
      Platform.OS === "web"
        ? ["application/json", ".json"]
        : "application/json",
    copyToCacheDirectory: true,
    base64: false,
    multiple: true,
  });
  if (result.canceled) return;
  const assets = result.assets;
  const sizeError =
    "한 번에 256MiB까지 읽을 수 있어요. 큰 묶음은 1번 파일부터 한 개씩 가져와 주세요.";
  try {
    if (!assets.length) return;
    if (
      assets.length > 256 ||
      assets.reduce((sum, f) => sum + (f.size ?? 0), 0) > MAX_BATCH_BYTES
    )
      throw new Error(sizeError);
    const parsed: BackupFile[] = [];
    let total = 0;
    for (const asset of assets) {
      if ((asset.size ?? 0) > MAX_BACKUP_BYTES)
        throw new Error("각 파일은 50MiB 이하여야 해요.");
      const blob =
        Platform.OS === "web"
          ? (asset.file ?? (await (await fetch(asset.uri)).blob()))
          : new File(asset.uri);
      if (blob.size > MAX_BACKUP_BYTES)
        throw new Error("각 파일은 50MiB 이하여야 해요.");
      if (total + blob.size > MAX_BATCH_BYTES) throw new Error(sizeError);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      total += bytes.byteLength;
      if (bytes.byteLength > MAX_BACKUP_BYTES)
        throw new Error("각 파일은 50MiB 이하여야 해요.");
      if (total > MAX_BATCH_BYTES) throw new Error(sizeError);
      let value: unknown;
      try {
        value = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
      } catch (e) {
        if (e instanceof SyntaxError)
          throw new Error("올바른 JSON 백업 파일이 아닙니다.");
        throw new Error(
          "백업 파일의 글자를 읽을 수 없어요. 원본 UTF-8 JSON 백업을 다시 선택해 주세요.",
        );
      }
      parsed.push(readBackupFile(value));
    }
    return combineBackupFiles(parsed);
  } finally {
    if (Platform.OS === "web")
      for (const asset of assets) {
        if (asset.uri.startsWith("blob:")) URL.revokeObjectURL(asset.uri);
      }
  }
}
export async function importReferenceCSV(): Promise<string | undefined> {
  const result = await DocumentPicker.getDocumentAsync({
    type:
      Platform.OS === "web" ? ["text/csv", "text/plain", ".csv"] : "text/csv",
    copyToCacheDirectory: true,
  });
  if (result.canceled) return;
  const asset = result.assets[0];
  const maxBytes = 2 * 1024 * 1024;
  if (asset.size && asset.size > maxBytes)
    throw new Error("2MB 이하의 CSV 파일을 선택해 주세요.");
  const bytes =
    Platform.OS === "web"
      ? new Uint8Array(await (await fetch(asset.uri)).arrayBuffer())
      : await new File(asset.uri).bytes();
  if (bytes.byteLength > maxBytes)
    throw new Error("2MB 이하의 CSV 파일을 선택해 주세요.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(
      "한글을 보존할 수 있도록 UTF-8 형식의 CSV로 저장한 뒤 다시 선택해 주세요.",
    );
  }
}
export async function exportCalendar(data: AppData) {
  const result = calendarContent(data.devices, data.settings.leadDays);
  if (!result.count) return 0;
  await exportText(
    `carefolio-reminders-${today()}.ics`,
    result.content,
    "text/calendar",
  );
  return result.count;
}
