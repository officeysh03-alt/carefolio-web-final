import React, { useEffect, useRef, useState } from "react";
import { Switch, View } from "react-native";
import type { Device } from "./domain";
import { buildDeviceSummary, deviceSummaryFilename } from "./device-summary";
import { exportText } from "./files";
import { Button, C, Row, Txt } from "./ui";

export function DeviceSummaryExport({
  device,
  notify,
}: {
  device: Device;
  notify: (message: string) => void;
}) {
  const [includeSerial, setIncludeSerial] = useState(false);
  const [includeAmounts, setIncludeAmounts] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  useEffect(() => {
    setIncludeSerial(false);
    setIncludeAmounts(false);
    setIncludeNotes(false);
    setError("");
  }, [device.id]);
  return (
    <View
      style={{ gap: 12, padding: 16, backgroundColor: C.bg, borderRadius: 12 }}
    >
      <Txt weight="700" size={17}>
        기기 요약 내보내기
      </Txt>
      <Txt size={15} color={C.muted}>
        현재 기기 한 대의 저장 기록을 텍스트 파일로 내려받아요.
        일련번호·금액·메모는 선택할 때만 포함해요. 영수증과 라벨 사진·원문은
        항상 제외해요.
      </Txt>
      <Txt size={15} color={C.muted}>
        근거 URL의 상세 주소는 제외해요. 자유 입력 메모를 포함하면 메모에 적은
        개인 정보도 함께 담길 수 있어요.
      </Txt>
      {[
        {
          label: "일련번호 포함",
          value: includeSerial,
          change: setIncludeSerial,
        },
        {
          label: "금액 포함",
          value: includeAmounts,
          change: setIncludeAmounts,
        },
        {
          label: "자유 입력 메모 포함",
          value: includeNotes,
          change: setIncludeNotes,
        },
      ].map((option) => (
        <Row key={option.label} style={{ justifyContent: "space-between" }}>
          <Txt size={15}>{option.label}</Txt>
          <Switch
            accessibilityLabel={option.label}
            value={option.value}
            onValueChange={option.change}
            disabled={busy}
            trackColor={{ false: "#D7DEEA", true: C.blue }}
          />
        </Row>
      ))}
      {includeNotes ? (
        <Txt size={14} color={C.muted}>
          자유 입력 메모에는 개인정보나 금액이 적혀 있을 수 있어요. 전달 전에
          파일 내용을 확인해 주세요.
        </Txt>
      ) : null}
      {error ? (
        <Txt size={15} color="#C04F57" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <Button
        icon="download"
        disabled={busy}
        onPress={async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          setError("");
          try {
            await exportText(
              deviceSummaryFilename(),
              buildDeviceSummary(device, {
                includeSerial,
                includeAmounts,
                includeNotes,
              }),
              "text/plain;charset=utf-8",
            );
            notify("기기 요약 파일을 내보냈어요.");
          } catch {
            setError("기기 요약 파일을 내보내지 못했어요. 다시 시도해 주세요.");
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        }}
      >
        {busy ? "요약 파일 만드는 중…" : "기기 요약 파일 내보내기"}
      </Button>
    </View>
  );
}
