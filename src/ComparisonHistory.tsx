import React, { useState } from "react";
import { View } from "react-native";
import { Card, Txt, Row, Button, C, Empty } from "./ui";
import {
  compareCosts,
  money,
  displayDate,
  type CostComparison,
} from "./domain";
export function ComparisonHistory({
  records,
  onLoad,
  onRemove,
}: {
  records: CostComparison[];
  onLoad: (record: CostComparison) => void;
  onRemove: (id: string) => Promise<void>;
}) {
  const [deleting, setDeleting] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Card style={{ gap: 18 }}>
      <Txt size={19} weight="700">
        저장한 비교 {records.length}건
      </Txt>
      {!records.length ? (
        <Txt size={15} color={C.muted}>
          비교 결과를 기기에 저장하면 다음에 다시 불러올 수 있어요.
        </Txt>
      ) : (
        [...records].reverse().map((record) => {
          const result = compareCosts(
            record.repair,
            record.replacement,
            record.resale,
          );
          return (
            <View
              key={record.id}
              style={{
                padding: 15,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: 12,
                gap: 9,
              }}
            >
              <Row
                style={{ justifyContent: "space-between", flexWrap: "wrap" }}
              >
                <Txt weight="600" size={16}>
                  {record.reason || "비용 비교"}
                </Txt>
                <Txt size={14} color={C.muted}>
                  {displayDate(record.date)}
                </Txt>
              </Row>
              <Txt size={15}>
                수리 {money(record.repair)}원 · 교체 순비용 {money(result.net)}
                원
              </Txt>
              {record.breakdown && (
                <Txt size={15} color={C.muted}>
                  부품비 {money(record.breakdown.parts)}원 · 기술료·기타 비용{" "}
                  {money(record.breakdown.service)}원
                </Txt>
              )}
              <Txt size={14} color={C.muted}>
                {record.source || "가격 출처 미입력"} ·{" "}
                {record.replacementType === "new" ? "새 제품" : "중고 제품"}
              </Txt>
              <Row style={{ flexWrap: "wrap" }}>
                <Button
                  small
                  variant="secondary"
                  onPress={() => onLoad(record)}
                >
                  이 비교 불러오기
                </Button>
                <Button
                  small
                  variant="ghost"
                  onPress={() => setDeleting(record.id)}
                >
                  비교 기록 삭제
                </Button>
              </Row>
              {deleting === record.id ? (
                <View
                  style={{
                    gap: 9,
                    backgroundColor: "#FFF4F4",
                    borderRadius: 10,
                    padding: 12,
                  }}
                >
                  <Txt size={15}>이 비교 기록을 삭제할까요?</Txt>
                  <Row>
                    <Button
                      small
                      disabled={busy}
                      variant="secondary"
                      onPress={() => setDeleting(undefined)}
                    >
                      취소
                    </Button>
                    <Button
                      small
                      disabled={busy}
                      variant="danger"
                      onPress={async () => {
                        setBusy(true);
                        setError("");
                        try {
                          await onRemove(record.id);
                          setDeleting(undefined);
                        } catch (e) {
                          setError(
                            e instanceof Error
                              ? e.message
                              : "삭제하지 못했어요. 다시 시도해 주세요.",
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      삭제 확인
                    </Button>
                  </Row>
                </View>
              ) : null}
            </View>
          );
        })
      )}
      {error ? (
        <Txt color="#C04F57" size={15}>
          {error}
        </Txt>
      ) : null}
    </Card>
  );
}
