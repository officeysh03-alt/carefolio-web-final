import React, { useState } from "react";
import { View } from "react-native";
import { C, Button, Txt } from "./ui";
import { downloadBackupPart } from "./files";
import { MAX_BATCH_BYTES, type BackupFile } from "./backup-volumes";

export function BackupDownloads({ parts }: { parts: BackupFile[] }) {
  const [saved, setSaved] = useState<number[]>([]);
  const [error, setError] = useState("");
  return (
    <View style={{ gap: 12 }}>
      <Txt size={16} weight="600">
        분할 백업 {parts.length}개
      </Txt>
      <Txt size={16}>
        사진 원본을 포함해 파일당 50MiB 이내로 나눴어요. 각 파일을 같은 폴더에
        저장해 주세요. 복원할 때 같은 묶음의 모든 번호를 함께 선택하세요.
      </Txt>
      <Txt size={15} color={C.muted}>
        묶음이 {MAX_BATCH_BYTES / (1024 * 1024)}MiB를 넘으면 1번부터 하나씩
        가져오세요. 기존 기록을 교체하려면 첫 파일에서만 교체를 선택하고
        나머지는 순서대로 합쳐 주세요.
      </Txt>
      {parts.map((file, index) => (
        <Button
          key={index}
          variant="secondary"
          icon="download"
          onPress={async () => {
            try {
              await downloadBackupPart(file);
              setSaved((old) => (old.includes(index) ? old : [...old, index]));
              setError("");
            } catch {
              setError(
                `${index + 1}번 파일을 내보내지 못했어요. 다시 시도해 주세요.`,
              );
            }
          }}
        >
          {index + 1}번 파일 {saved.includes(index) ? "다시 저장" : "저장"} ·
          기기 {file.data.devices.length}대 · 참고가격{" "}
          {file.data.referencePrices?.length ?? 0}건
          {file.data.receiptPhotos?.length
            ? ` · 보관 사진 ${file.data.receiptPhotos.length}장`
            : ""}
        </Button>
      ))}
      <Txt size={15} accessibilityLiveRegion="polite">
        다운로드 요청 {saved.length}/{parts.length}개 · 저장된 파일을 확인해
        주세요.
      </Txt>
      {error ? (
        <Txt size={15} accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}
