import React, { useMemo, useState } from "react";
import { Switch, View } from "react-native";
import { Sheet } from "./modals";
import { Choices, Txt, Row, Button, C } from "./ui";
import { mergeBackup, replacementImpact, type AppData } from "./domain";
import { exportBackup } from "./files";
import { BackupDownloads } from "./BackupDownloads";
import type { Volume, BackupFile } from "./backup-volumes";
export function BackupRestore({
  current,
  incoming,
  volume,
  onClose,
  onRestore,
}: {
  current: AppData;
  incoming: AppData;
  volume?: Volume;
  onClose: () => void;
  onRestore: (data: AppData) => Promise<void>;
}) {
  const [mode, setMode] = useState<"merge" | "replace">("merge"),
    [busy, setBusy] = useState(false),
    [acknowledged, setAcknowledged] = useState<AppData>(),
    [exported, setExported] = useState(false),
    [backupParts, setBackupParts] = useState<BackupFile[]>(),
    [error, setError] = useState("");
  const merged = useMemo(
    () => mergeBackup(current, incoming),
    [current, incoming],
  );
  const impact = useMemo(
    () =>
      mode === "replace"
        ? {
            devices: replacementImpact(current.devices, incoming.devices),
            prices: replacementImpact(
              current.referencePrices ?? [],
              incoming.referencePrices ?? [],
            ),
            photos: replacementImpact(
              current.receiptPhotos ?? [],
              incoming.receiptPhotos ?? [],
            ),
          }
        : undefined,
    [mode, current, incoming],
  );
  const needsConsent =
    !!impact &&
    impact.devices.removed +
      impact.devices.changed +
      impact.prices.removed +
      impact.prices.changed +
      impact.photos.removed +
      impact.photos.changed >
      0;
  const restoreDisabled = busy || (needsConsent && acknowledged !== current);
  return (
    <Sheet title="백업 파일로 복원할까요?" onClose={() => !busy && onClose()}>
      {volume ? (
        <Txt size={16} weight="600">
          분할 백업 {volume.index}/{volume.total}번 · 묶음 {volume.set}. 이
          파일에는 전체 기록의 일부가 들어 있어요. 모든 번호를 함께 선택하거나
          1번부터 차례로 복원해 주세요.
        </Txt>
      ) : null}
      <Txt size={16}>
        현재 기기 {current.devices.length}대 · 백업 파일 기기{" "}
        {incoming.devices.length}대
      </Txt>
      {incoming.referencePrices?.length || current.referencePrices?.length ? (
        <Txt size={16}>
          백업 참고가격 {incoming.referencePrices?.length ?? 0}건 · 현재{" "}
          {current.referencePrices?.length ?? 0}건
        </Txt>
      ) : null}
      {incoming.receiptPhotos?.length || current.receiptPhotos?.length ? (
        <Txt size={16}>
          보관 사진 · 백업 {incoming.receiptPhotos?.length ?? 0}장 · 현재{" "}
          {current.receiptPhotos?.length ?? 0}장
        </Txt>
      ) : null}
      <Choices
        label="복원 방법"
        value={mode}
        onChange={(next) => {
          if (busy) return;
          setMode(next);
          setAcknowledged(undefined);
          setError("");
        }}
        options={[
          { value: "merge", label: "기존 기록과 합치기" },
          ...(!volume || volume.index === 1
            ? [{ value: "replace" as const, label: "전체 교체" }]
            : []),
        ]}
      />
      <View
        style={{ backgroundColor: C.bg, padding: 16, borderRadius: 12, gap: 8 }}
      >
        <Txt size={16}>
          {mode === "merge"
            ? `${merged.added}대 추가 · 같은 기록 ${merged.skipped}대 제외`
            : "기기·영수증·보증·수리·비교·참고가격 기록을 백업 파일의 내용으로 교체해요."}
        </Txt>
        {mode === "merge" && incoming.referencePrices?.length ? (
          <Txt size={15}>
            참고가격 {merged.pricesAdded}건 추가 · 같은 자료{" "}
            {merged.pricesSkipped}건 제외
          </Txt>
        ) : null}
        {mode === "merge" && incoming.receiptPhotos?.length ? (
          <Txt size={15}>
            보관 사진 {merged.photosAdded}장 추가 · 같은 사진{" "}
            {merged.photosSkipped}장 제외
          </Txt>
        ) : null}
        {impact ? (
          <View style={{ gap: 4 }}>
            <Txt size={16} weight="600">
              현재 기록에서 바뀌는 내용
            </Txt>
            <Txt size={16}>
              기기 {impact.devices.removed}대 삭제 · {impact.devices.changed}대
              덮어쓰기
            </Txt>
            <Txt size={16}>
              참고가격 {impact.prices.removed}건 삭제 · {impact.prices.changed}
              건 덮어쓰기
            </Txt>
            {impact.photos.removed || impact.photos.changed ? (
              <Txt size={16}>
                보관 사진 {impact.photos.removed}장 삭제 ·{" "}
                {impact.photos.changed}장 덮어쓰기
              </Txt>
            ) : null}
          </View>
        ) : null}
        <Txt size={15} color={C.muted}>
          {mode === "merge"
            ? "기존 기기는 유지해요. 같은 ID에 다른 내용이 있으면 별도 기기로 추가해 두 기록을 모두 보관해요."
            : "전체 교체하면 알림 기준일도 백업 파일의 값으로 바뀌어요. 앱 내 알림은 설정에서 다시 켤 수 있어요."}
        </Txt>
      </View>
      {needsConsent ? (
        <View style={{ gap: 10 }}>
          <Button
            variant="secondary"
            icon="download"
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              setError("");
              try {
                const parts = await exportBackup(current);
                if (parts) setBackupParts(parts);
                else setExported(true);
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "현재 기록을 백업하지 못했어요.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            교체 전 현재 기록 내보내기
          </Button>
          {backupParts ? <BackupDownloads parts={backupParts} /> : null}
          {exported ? (
            <Txt size={15} accessibilityLiveRegion="polite">
              파일이 저장된 위치를 확인해 주세요. 백업에는 영수증 원본과
              일련번호가 포함될 수 있어요.
            </Txt>
          ) : null}
          <Row style={{ justifyContent: "space-between" }}>
            <Txt size={16} style={{ flex: 1 }}>
              삭제·덮어쓸 기록을 확인했어요.
            </Txt>
            <Switch
              accessibilityLabel="삭제·덮어쓸 기록 확인"
              disabled={busy}
              value={acknowledged === current}
              onValueChange={(checked) =>
                setAcknowledged(checked ? current : undefined)
              }
            />
          </Row>
        </View>
      ) : null}
      {error ? (
        <Txt size={15} color="#C04F57" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <Row style={{ justifyContent: "flex-end" }}>
        <Button variant="secondary" disabled={busy} onPress={onClose}>
          취소
        </Button>
        <Button
          disabled={restoreDisabled}
          onPress={async () => {
            if (restoreDisabled) return;
            setBusy(true);
            try {
              await onRestore(mode === "merge" ? merged.data : incoming);
              onClose();
            } catch (e) {
              setError(
                e instanceof Error
                  ? e.message
                  : "복원하지 못했어요. 기존 기록은 유지됩니다.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "복원 중…" : "복원하기"}
        </Button>
      </Row>
    </Sheet>
  );
}
