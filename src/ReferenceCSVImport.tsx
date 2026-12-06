import React, { useMemo, useRef, useState } from "react";
import { Switch, View } from "react-native";
import { importReferenceCSV } from "./files";
import { previewReferenceCSV, type ReferenceCSVPreview } from "./reference-csv";
import type { ReferencePrice } from "./reference-prices";
import { today } from "./domain";
import { Button, C, Card, Row, Txt } from "./ui";

export function ReferenceCSVImport({
  observations,
  onChange,
  notify,
}: {
  observations: ReferencePrice[];
  onChange: (next: ReferencePrice[]) => Promise<void>;
  notify: (message: string) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  // Reading this ref immediately before apply includes changes made elsewhere
  // in the app while this file preview was open.
  const latest = useRef({ observations, onChange });
  latest.current = { observations, onChange };

  const now = today();
  const { preview, previewError } = useMemo((): {
    preview?: ReferenceCSVPreview;
    previewError: string;
  } => {
    if (draft === undefined) return { previewError: "" };
    try {
      return {
        preview: previewReferenceCSV(draft, observations, now),
        previewError: "",
      };
    } catch (e) {
      return {
        previewError:
          e instanceof Error ? e.message : "CSV 내용을 검토하지 못했어요.",
      };
    }
  }, [draft, observations, now]);
  const addedSamples =
    preview && !preview.errors.length
      ? Math.max(
          0,
          preview.records.filter((item) => item.sample === true).length -
            observations.filter((item) => item.sample === true).length,
        )
      : 0;

  async function choose() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setDraft(undefined);
    setConfirmed(false);
    try {
      const text = await importReferenceCSV();
      if (text !== undefined) setDraft(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "CSV 파일을 읽지 못했어요.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function apply() {
    if (busyRef.current || !confirmed || draft === undefined) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const current = latest.current;
      const fresh = previewReferenceCSV(draft, current.observations);
      if (fresh.errors.length) {
        setConfirmed(false);
        setError(
          `현재 자료와 다시 대조한 결과 오류 ${fresh.errors.length}건이 있어 저장하지 않았어요. 파일을 수정한 뒤 다시 선택해 주세요.`,
        );
        return;
      }
      if (fresh.added === 0) {
        setConfirmed(false);
        setError(
          "이미 저장된 자료와 중복되어 추가할 참고가격이 없어요. 현재 기록은 유지했어요.",
        );
        return;
      }
      await current.onChange(fresh.records);
      setDraft(undefined);
      setConfirmed(false);
      notify(
        `참고가격 ${fresh.added}건을 가져왔어요. 중복 ${fresh.skipped}건은 제외했어요.`,
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "참고가격을 가져오지 못했어요. 다시 시도해 주세요.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: 14 }}>
      <Txt size={19} weight="700">
        참고가격 CSV 가져오기
      </Txt>
      <Txt size={15} color={C.muted}>
        모델·외관·가격 종류·출처·확인일이 있는 CSV를 선택해 검토해요.
        키보드와 오디오는 category 열에 keyboard 또는 audio를 입력하면 storageGB 값을 비워 둘 수 있어요.
      </Txt>
      <Txt size={15} color={C.muted}>
        operation 열에 정상 작동은 working, 일부 기능 이상은 impaired,
        고장·부품용은 broken, 미확인은 unknown을 입력해 주세요. 빈 값과 이전 CSV는
        미확인으로 보관해요. 정상 작동을 확인한 자료만 판매가 추천에 사용해요.
      </Txt>
      <Row style={{ flexWrap: "wrap" }}>
        <Button
          variant="secondary"
          icon="upload"
          disabled={busy}
          onPress={choose}
        >
          {busy && draft === undefined
            ? "CSV 파일 읽는 중…"
            : "참고가격 CSV 가져오기"}
        </Button>
        {draft !== undefined ? (
          <Button
            variant="ghost"
            disabled={busy}
            onPress={() => {
              setDraft(undefined);
              setConfirmed(false);
              setError("");
            }}
          >
            CSV 가져오기 취소
          </Button>
        ) : null}
      </Row>
      {preview ? (
        <View
          style={{
            padding: 14,
            borderRadius: 10,
            backgroundColor: C.bg,
            gap: 9,
          }}
        >
          <Txt size={16} weight="600">
            CSV 검토 결과
          </Txt>
          <Txt size={15}>
            전체 {preview.totalRows}행 · 추가 예정 {preview.added}건 · 중복 제외{" "}
            {preview.skipped}건 · 오류 {preview.errors.length}건
          </Txt>
          {preview.errors.length ? (
            <>
              <Txt size={15} color="#C04F57" accessibilityRole="alert">
                오류가 있어 가져올 수 없어요. 오류를 수정한 파일을 다시 선택해
                주세요. 현재 기록은 유지됩니다.
              </Txt>
              {preview.errors.slice(0, 10).map((item, index) => (
                <Txt key={`${item.row}-${index}`} size={15} color="#C04F57">
                  {item.row}행: {item.message}
                </Txt>
              ))}
              {preview.errors.length > 10 ? (
                <Txt size={14} color={C.muted}>
                  오류 {preview.errors.length}건 중 처음 10건을 표시했어요.
                </Txt>
              ) : null}
            </>
          ) : (
            <>
              <Txt size={15}>
                추가 예정 일반 자료 {preview.added - addedSamples}건 · 시연용
                샘플 {addedSamples}건
              </Txt>
              <Txt size={14} color={C.muted}>
                시연용 샘플은 별도로 저장하며 참고가격 범위 계산에서 제외해요.
                실제 자료는 직접 확인한 출처와 확인일이 필요해요.
              </Txt>
              <Row
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Txt size={15} style={{ flex: 1 }}>
                  CSV 각 행의 모델·용량·상태·가격·출처·확인일을 대조했어요.
                </Txt>
                <Switch
                  accessibilityLabel="CSV 출처와 확인일 확인"
                  value={confirmed}
                  onValueChange={setConfirmed}
                  disabled={busy}
                  trackColor={{ false: "#D7DEEA", true: C.blue }}
                />
              </Row>
              <Button
                disabled={busy || !confirmed || preview.added === 0}
                onPress={apply}
              >
                {busy ? "참고가격 가져오는 중…" : "검토한 참고가격 가져오기"}
              </Button>
              {!preview.added ? (
                <Txt size={15} color={C.muted}>
                  추가할 새 참고가격이 없어요.
                </Txt>
              ) : null}
            </>
          )}
        </View>
      ) : null}
      {error || previewError ? (
        <Txt size={15} color="#C04F57" accessibilityRole="alert">
          {error || previewError}
        </Txt>
      ) : null}
    </Card>
  );
}
