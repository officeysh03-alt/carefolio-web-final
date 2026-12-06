import React, { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, Switch, View } from "react-native";
import { displayDate, money, today, uid, type Device } from "./domain";
import {
  isPeripheralCategory,
  matchesReferenceDevice,
  parseReferencePrices,
  referenceOperationLabels,
  referencePriceKindLabels,
  summarizeReferencePrices,
  validateReferencePrice,
  type ReferenceGrade,
  type ReferenceOperation,
  type ReferencePrice,
  type ReferencePriceKind,
} from "./reference-prices";
import { Button, C, Card, Choices, Field, Row, Txt } from "./ui";

const gradeLabels: Record<ReferenceGrade, string> = {
  good: "양호",
  fair: "사용감 있음",
  damaged: "파손·고장",
};
const kinds: ReferencePriceKind[] = ["listing", "buyback", "sold"];
const operationOptions = (Object.keys(referenceOperationLabels) as ReferenceOperation[]).map(value => ({
  value, label: referenceOperationLabels[value],
}));

export type ReferencePricesPanelProps = {
  device?: Device;
  observations: ReferencePrice[];
  onChange: (next: ReferencePrice[]) => Promise<void>;
  notify: (message: string) => void;
  onDetails?: (device: Device, tab: "info" | "profile") => void;
};

export function ReferencePricesPanel({
  device,
  observations: rawObservations,
  onChange,
  notify,
  onDetails,
}: ReferencePricesPanelProps) {
  const observations = useMemo(
    () => parseReferencePrices(rawObservations),
    [rawObservations],
  );
  const [kind, setKind] = useState<ReferencePriceKind>("listing");
  const [operation, setOperation] = useState<ReferenceOperation>("unknown");
  const [price, setPrice] = useState("");
  const [source, setSource] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [observedAt, setObservedAt] = useState(today());
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string>();
  const [visibleCount, setVisibleCount] = useState(10);
  const [scope, setScope] = useState<"device" | "all">("device");
  const grade = device?.profile?.grade;
  const peripheral = isPeripheralCategory(device?.category);
  const comparisonFields = peripheral ? "모델·상태" : "모델·용량·상태";
  const now = today();
  const summary = useMemo(
    () =>
      device
        ? summarizeReferencePrices(
            {
              model: device.model,
              category: device.category,
              storageGB: device.profile?.storageGB,
              grade: grade === "unknown" ? undefined : grade,
            },
            observations,
            now,
          )
        : undefined,
    [device?.model, device?.category, device?.profile?.storageGB, grade, observations, now],
  );
  const matching = useMemo(
    () =>
      observations
        .filter(
          (item) =>
            device &&
            matchesReferenceDevice(item, { model: device.model, category: device.category,
              storageGB: device.profile?.storageGB, grade: grade === "unknown" ? undefined : grade }),
        )
        .slice()
        .sort(
          (a, b) =>
            b.observedAt.localeCompare(a.observedAt) ||
            a.id.localeCompare(b.id),
        ),
    [device?.model, device?.category, device?.profile?.storageGB, grade, observations],
  );
  const identityComplete = summary?.identityComplete === true;
  const needsModel = device && !device.model.trim();
  const activeScope = identityComplete ? scope : "all";
  const listed = useMemo(
    () =>
      activeScope === "device"
        ? matching
        : observations
            .slice()
            .sort(
              (a, b) =>
                b.observedAt.localeCompare(a.observedAt) ||
                a.id.localeCompare(b.id),
            ),
    [activeScope, matching, observations],
  );
  useEffect(() => {
    setKind("listing");
    setOperation("unknown");
    setPrice("");
    setSource("");
    setSourceUrl("");
    setObservedAt(today());
    setConfirmed(false);
    setError("");
    setDeleting(undefined);
    setVisibleCount(10);
    setScope("device");
  }, [
    device?.id,
    device?.category,
    device?.model,
    device?.profile?.storageGB,
    device?.profile?.grade,
  ]);

  async function add() {
    if (busy || !device || !identityComplete) return;
    setError("");
    if (!confirmed) {
      setError(
        `출처 원문에서 같은 ${comparisonFields}의 가격과 확인일을 대조한 뒤 확인 표시를 켜 주세요.`,
      );
      return;
    }
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(price.trim())) {
      setError("참고가격은 1원 이상의 원 단위 정수로 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      const next = validateReferencePrice({
        id: uid(),
        model: device.model,
        category: peripheral ? device.category : undefined,
        storageGB: device.profile?.storageGB,
        grade: device.profile?.grade,
        operation,
        kind,
        price: Number(price.replaceAll(",", "")),
        source,
        sourceUrl,
        observedAt,
        sample: false,
      });
      if (next.observedAt > today())
        throw new Error("확인일은 오늘 이후로 입력할 수 없어요.");
      const result = parseReferencePrices([...observations, next]);
      await onChange(result);
      setOperation("unknown");
      setPrice("");
      setSource("");
      setSourceUrl("");
      setConfirmed(false);
      notify("출처와 확인일을 포함한 참고가격을 저장했어요.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "참고가격을 저장하지 못했어요.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: 18 }}>
      <Txt size={19} weight="700">
        출처가 있는 참고가격
      </Txt>
      {device && summary?.identityComplete ? (
        <>
          <Txt size={15} color={C.muted}>
            {device.model} · {device.profile?.storageGB ? `${device.profile.storageGB}GB · ` : ""}{" "}
            {gradeLabels[grade as ReferenceGrade]} 상태 기준이에요. 최근 30일의
            서로 다른 URL 3개 이상이 모인 가격 종류만 요약해요. 같은 판매글의
            반복 확인은 한 URL로 계산해요.
          </Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {kinds.map((value) => {
              const group = summary.groups[value];
              return (
                <View
                  key={value}
                  style={{
                    flex: 1,
                    minWidth: 160,
                    gap: 7,
                    padding: 14,
                    borderRadius: 12,
                    backgroundColor: C.bg,
                  }}
                >
                  <Txt size={16} weight="700">
                    {group.label}
                  </Txt>
                  <Txt size={15} color={C.muted}>
                    최근 자료 {group.sourceCount}개 URL
                  </Txt>
                  {group.status === "sufficient" ? (
                    <>
                      <Txt size={16} weight="600">
                        {money(group.min!)}~{money(group.max!)}원
                      </Txt>
                      <Txt size={15} color={C.muted}>
                        중앙값 {money(group.median!)}원
                      </Txt>
                    </>
                  ) : (
                    <Txt size={16} color={C.amber}>
                      자료 부족
                    </Txt>
                  )}
                </View>
              );
            })}
          </View>
          <Txt size={14} color={C.muted}>
            위 범위에는 작동 상태가 다른 매물도 포함돼요. 판매가 추천은 정상 작동을
            확인한 거래 완료가격과 게시가격을 종류별로 따로 계산해요.
            수리·교체 비교의 입력값은 직접 결정해 주세요.
          </Txt>

          <View
            style={{
              gap: 14,
              padding: 16,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: C.line,
            }}
          >
            <Txt size={16} weight="700">
              참고가격 직접 등록
            </Txt>
            <Choices
              label="비교 매물의 작동 상태"
              value={operation}
              onChange={value => {
                setOperation(value);
                setConfirmed(false);
              }}
              options={operationOptions}
            />
            <Txt size={14} color={C.muted}>
              출처에서 이 매물의 작동 여부를 확인해 주세요. 정상 작동이 확인된
              매물의 가격만 내 기기의 중고 판매가 추천에 반영해요.
            </Txt>
            <Choices
              label="참고가격 종류"
              value={kind}
              onChange={(value) => {
                setKind(value);
                setConfirmed(false);
              }}
              options={kinds.map((value) => ({
                value,
                label: referencePriceKindLabels[value],
              }))}
            />
            <Row style={{ flexWrap: "wrap" }}>
              <Field
                label="참고가격 (원)"
                required
                value={price}
                onChange={(value) => {
                  setPrice(value);
                  setConfirmed(false);
                }}
                number
                placeholder="직접 확인한 가격"
              />
              <Field
                label="가격 확인일"
                required
                value={observedAt}
                onChange={(value) => {
                  setObservedAt(value);
                  setConfirmed(false);
                }}
                placeholder="YYYY-MM-DD"
                hint="실제로 출처를 확인한 날짜를 입력해 주세요."
              />
            </Row>
            <Field
              label="가격 출처 이름"
              required
              value={source}
              onChange={(value) => {
                setSource(value);
                setConfirmed(false);
              }}
              placeholder="예: 판매글 또는 매입 견적 제공처"
            />
            <Field
              label="가격 출처 URL"
              required
              value={sourceUrl}
              onChange={(value) => {
                setSourceUrl(value);
                setConfirmed(false);
              }}
              placeholder="https://"
              hint={peripheral ? "같은 모델·외관 상태의 실제 자료 URL을 입력해 주세요." : "같은 모델·용량·외관 상태의 실제 자료 URL을 입력해 주세요."}
            />
            <Row
              style={{ justifyContent: "space-between", alignItems: "center" }}
            >
              <Txt size={15} color={C.muted} style={{ flex: 1 }}>
                출처의 {comparisonFields}·가격·확인일을 직접 대조했어요.
              </Txt>
              <Switch
                accessibilityLabel="가격 출처와 확인일 확인"
                value={confirmed}
                onValueChange={setConfirmed}
                disabled={busy}
                trackColor={{ false: "#D7DEEA", true: C.blue }}
              />
            </Row>
            <Button disabled={busy} onPress={add}>
              {busy ? "저장 중…" : "참고가격 저장"}
            </Button>
          </View>
        </>
      ) : (
        <View style={{ gap: 12 }}>
          <Txt size={15} color={C.muted}>
            {needsModel
              ? "같은 모델의 가격을 비교하려면 기기 상세에서 모델명을 추가해 주세요."
              : peripheral
                ? "같은 모델의 가격을 비교하려면 기기 상세에서 모델명·외관 상태를 확인해 주세요."
              : device
                ? "가격 비교를 위해 기기 상세에서 모델명·저장 용량·외관 상태를 확인해 주세요. 외관 상태가 ‘확인 전’이면 가격을 합산하지 않아요."
                : "기기를 선택하면 같은 모델·용량·상태의 가격을 비교할 수 있어요."}{" "}
            저장한 전체 가격 자료는 기기 선택이나 상태 기록 없이도 아래에서
            확인하고 삭제할 수 있어요.
          </Txt>
          {device && onDetails ? (
            <Button
              small
              variant="secondary"
              onPress={() => onDetails(device, needsModel ? "info" : "profile")}
            >
              {needsModel ? "기기 정보 열기" : "기기 상태 기록하기"}
            </Button>
          ) : null}
        </View>
      )}
      {error ? (
        <Txt size={15} color="#C04F57" accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <Choices
        label="참고가격 목록 범위"
        value={activeScope}
        onChange={(value) => {
          setScope(value);
          setVisibleCount(10);
          setDeleting(undefined);
          setError("");
        }}
        options={[
          ...(identityComplete
            ? [{ value: "device" as const, label: "현재 기기 조건 자료" }]
            : []),
          { value: "all", label: "전체 참고가격 자료" },
        ]}
      />
      {activeScope === "all" ? (
        <Txt size={14} color={C.muted}>
          전체 목록에는 다른 모델·용량·상태와 시연 자료도 포함돼요. 위 가격
          통계는 선택한 기기와 같은 조건의 최근 자료만 계산해요.
        </Txt>
      ) : null}
      <Txt size={16} weight="700">
        {activeScope === "all" ? "전체 참고가격" : "이 기기 조건의 자료"}{" "}
        {listed.length}건
      </Txt>
      {!listed.length ? (
        <Txt size={15} color={C.muted}>
          저장한 가격 자료가 없어요. 출처를 확인한 뒤 직접 등록해 주세요.
        </Txt>
      ) : (
        listed.slice(0, visibleCount).map((item) => (
          <View
            key={item.id}
            style={{
              gap: 9,
              padding: 14,
              borderRadius: 12,
              backgroundColor: C.bg,
            }}
          >
            <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <Txt size={16} weight="700">
                {referencePriceKindLabels[item.kind]} · {money(item.price)}원
              </Txt>
              <Txt size={14} color={C.muted}>
                {displayDate(item.observedAt)} 확인
                {item.sample ? " · 시연 자료 제외" : ""}
              </Txt>
            </Row>
            {activeScope === "all" ? (
              <Txt size={15}>
                {item.model} · {item.storageGB ? `${item.storageGB}GB · ` : ""}{gradeLabels[item.grade]}
              </Txt>
            ) : null}
            <Txt size={15} color={C.muted}>
              {item.source}
            </Txt>
            <Txt size={14} color={C.muted}>
              매물 작동 상태 · {referenceOperationLabels[item.operation ?? "unknown"]}
            </Txt>
            <Row style={{ flexWrap: "wrap" }}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`가격 출처 열기: ${item.source}`}
                onPress={() =>
                  Linking.openURL(item.sourceUrl).catch(() =>
                    notify("출처 페이지를 열지 못했어요."),
                  )
                }
                style={{ paddingVertical: 10, paddingHorizontal: 2 }}
              >
                <Txt size={15} color={C.blue}>
                  출처 원문 열기
                </Txt>
              </Pressable>
              <Button
                small
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  setDeleting(item.id);
                  setError("");
                }}
              >
                참고가격 삭제
              </Button>
            </Row>
            {deleting === item.id ? (
              <View style={{ gap: 10 }}>
                <Txt size={15}>
                  이 참고가격 자료를 삭제할까요? 다른 자료와 기기 기록은
                  유지돼요.
                </Txt>
                <Row style={{ flexWrap: "wrap" }}>
                  <Button
                    small
                    variant="secondary"
                    disabled={busy}
                    onPress={() => setDeleting(undefined)}
                  >
                    삭제 취소
                  </Button>
                  <Button
                    small
                    variant="danger"
                    disabled={busy}
                    onPress={async () => {
                      setBusy(true);
                      setError("");
                      try {
                        await onChange(
                          observations.filter(
                            (record) => record.id !== item.id,
                          ),
                        );
                        setDeleting(undefined);
                        notify("참고가격 자료를 삭제했어요.");
                      } catch (e) {
                        setError(
                          e instanceof Error
                            ? e.message
                            : "참고가격을 삭제하지 못했어요.",
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    이 참고가격 삭제
                  </Button>
                </Row>
              </View>
            ) : null}
          </View>
        ))
      )}
      {listed.length > visibleCount ? (
        <Button
          small
          variant="secondary"
          onPress={() => setVisibleCount((count) => count + 10)}
        >
          가격 자료 더 보기
        </Button>
      ) : null}
    </Card>
  );
}
