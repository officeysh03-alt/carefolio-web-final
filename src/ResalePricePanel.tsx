import React, { useMemo, useState } from "react";
import { View } from "react-native";
import { daysUntil, money, parseWonInput, today, type Device } from "./domain";
import { recommendResalePrice } from "./resale-estimate";
import { resaleConditionLabels, type ResaleComparable } from "./profile";
import type { Research } from "./product-research";
import type { ReferencePrice } from "./reference-prices";
import { Button, C, Card, Field, Row, Txt } from "./ui";

type Props = {
  device: Device;
  identityKey: string;
  references: readonly ReferencePrice[];
  market?: Research["market"]["used"];
  loading: boolean;
  onEditCondition: () => void;
  onComparable: (value?: ResaleComparable) => Promise<void>;
};

function amount(value: number, currency: string) {
  return currency === "KRW"
    ? money(value) + "원"
    : value.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) +
        " " +
        currency;
}

export function ResalePricePanel({
  device,
  identityKey,
  references,
  market,
  loading,
  onEditCondition,
  onComparable,
}: Props) {
  const profile = device.profile;
  const condition = profile?.resaleCondition;
  const saved = profile?.resaleComparable;
  const now = today();
  const sameItem =
    !!saved &&
    saved.identityKey === identityKey &&
    saved.grade === profile?.grade;
  const age = sameItem && daysUntil(now, saved.checkedAt);
  const usable =
    typeof age === "number" && age >= 0 && age <= 30 ? saved : undefined;
  const [draft, setDraft] = useState(usable ? String(usable.priceWon) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const manualPrice = usable?.priceWon;
  const result = useMemo(
    () => recommendResalePrice(device, references, market, now, manualPrice),
    [device, references, market, now, manualPrice],
  );
  async function change(clear: boolean) {
    if (saving || !profile) return;
    const price = parseWonInput(draft);
    if (!clear && (price === undefined || price <= 0 || price > 1e9)) {
      setError("비교 가격은 1원부터 10억 원까지 원 단위로 입력해 주세요.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onComparable(
        clear
          ? undefined
          : {
              priceWon: price!,
              identityKey,
              grade: profile.grade,
              checkedAt: now,
            },
      );
      setDraft(clear ? "" : String(price));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "비교 가격을 저장하지 못했어요. 다시 시도해 주세요.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card style={{ gap: 12 }}>
      <Txt accessibilityRole="header" weight="700" size={19}>
        중고 판매가 추천
      </Txt>
      {condition && (
        <Txt size={15}>
          판매 전 하자 · {resaleConditionLabels[condition.level]}
        </Txt>
      )}
      {result.status === "ready" ? (
        <View style={{ gap: 5 }}>
          <Txt size={22} weight="700">
            추천 판매가 {amount(result.suggested, result.currency)}
          </Txt>
          {result.low !== result.high && (
            <Txt>
              제안 범위 {amount(result.low, result.currency)} ~{" "}
              {amount(result.high, result.currency)}
            </Txt>
          )}
          <Txt size={15}>
            {result.basisLabel} · 자료 {result.sampleCount}건
          </Txt>
          <Txt size={15}>
            기준 가격 {amount(result.baseline, result.currency)}
            {condition?.level === "functional"
              ? ` · 반영한 수리 견적 ${amount(result.deduction, result.currency)}`
              : ""}
          </Txt>
          <Txt size={15}>{result.message}</Txt>
        </View>
      ) : (
        <View style={{ gap: 4 }}>
          <Txt weight="600">
            {loading && result.status === "insufficient"
              ? "비교할 중고 매물 조회 중…"
              : "추천 판매가 산정 보류"}
          </Txt>
          <Txt size={15}>{result.message}</Txt>
        </View>
      )}
      <Button small variant="secondary" onPress={onEditCondition}>
        판매 상태·하자 입력
      </Button>
      {condition && condition.level !== "broken" && !!identityKey && (
        <View style={{ gap: 9 }}>
          <Field
            label="직접 확인한 비교 가격 (원)"
            number
            value={draft}
            onChange={(value) => {
              setDraft(value);
              setError("");
            }}
            hint="같은 모델·구성에 외관이 비슷하고 정상 작동을 직접 확인한 기기의 원화 가격을 입력해 주세요. 정상 작동이 확인된 국내 거래완료가나 게시가격이 각각 3건 미만이면 이 가격을 30일 동안 기준으로 써요."
          />
          {usable && (
            <Txt size={14} color={C.muted}>
              저장한 비교 가격 {money(usable.priceWon)}원 · 확인일{" "}
              {usable.checkedAt}
            </Txt>
          )}
          {sameItem && !usable && (
            <Txt size={14}>
              저장한 가격의 확인일이 유효 기간을 벗어났어요. 최근 가격을 확인해
              주세요.
            </Txt>
          )}
          {error && (
            <Txt size={14} color="#AF3747" accessibilityRole="alert">
              {error}
            </Txt>
          )}
          <Row style={{ flexWrap: "wrap" }}>
            <Button small disabled={saving} onPress={() => change(false)}>
              비교 가격 적용
            </Button>
            {sameItem && (
              <Button
                small
                disabled={saving}
                variant="ghost"
                onPress={() => change(true)}
              >
                비교 가격 지우기
              </Button>
            )}
          </Row>
        </View>
      )}
    </Card>
  );
}
