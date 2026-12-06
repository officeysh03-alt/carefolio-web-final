import React, { useState, useSyncExternalStore } from "react";
import { View, Pressable, Platform } from "react-native";
import { today, displayDate, parseWonInput, type Device } from "./domain";
import { C, Txt, Row, Button, Field, Choices, Icon } from "./ui";
import type { ProfileDraft, ProfileDrafts } from "./profile-drafts";
import {
  defaultProfile,
  preparationSteps,
  resaleConditionLabels,
  validateProfile,
  type DeviceProfile,
  type PreparationId,
  type ResaleCondition,
  type ResaleConditionLevel,
} from "./profile";

const grades: Record<DeviceProfile["grade"], string> = {
  good: "양호",
  fair: "사용감 있음",
  damaged: "파손·고장",
  unknown: "확인 전",
};
const resaleOptions = [
  { value: "unchecked" as const, label: "아직 확인하지 않음" },
  ...Object.entries(resaleConditionLabels).map(([value, label]) => ({
    value: value as ResaleConditionLevel,
    label,
  })),
];

export function DeviceProfilePanel({
  device,
  drafts,
  onUpdate,
  onResale,
  notify,
}: {
  device: Device & { profile?: DeviceProfile };
  drafts: ProfileDrafts;
  onUpdate: (device: Device) => Promise<void>;
  onResale?: () => void;
  notify: (message: string) => void;
}) {
  const saved = device.profile;
  const initial = saved ?? defaultProfile;
  const snapshot = () => drafts.get(device.id);
  const draft = useSyncExternalStore(drafts.subscribe, snapshot, snapshot);
  const {
    storage = String(initial.storageGB ?? ""),
    battery = String(initial.batteryHealth ?? ""),
    grade = initial.grade,
    usage = initial.usage,
    issues = initial.issues,
    resaleLevel = initial.resaleCondition?.level ?? "unchecked",
    defectDetails = initial.resaleCondition?.details ?? "",
    repairQuote = initial.resaleCondition?.level === "functional"
      ? String(initial.resaleCondition.repairCostWon ?? "")
      : "",
    preparation = initial.preparation ?? [],
  } = draft ?? {};
  const hasDefect = resaleLevel !== "unchecked" && resaleLevel !== "none";
  const dirty = Boolean(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function edit(patch: ProfileDraft) {
    if (busy) return;
    drafts.set(device.id, { ...drafts.get(device.id), ...patch });
    setError("");
  }
  function toggle(id: PreparationId) {
    edit({
      preparation: preparation.includes(id)
        ? preparation.filter((value) => value !== id)
        : [...preparation, id],
    });
  }
  async function save() {
    if (busy) return;
    if (storage.trim() && !/^\d+$/.test(storage.trim())) {
      setError("저장 용량은 1~16,384 사이의 정수로 입력하거나 비워 주세요.");
      return;
    }
    if (battery.trim() && !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(battery.trim())) {
      setError("배터리 성능은 0~100 사이의 숫자로 입력하거나 비워 주세요.");
      return;
    }
    let resaleCondition: ResaleCondition | undefined;
    if (hasDefect) {
      if (defectDetails.trim().length > 500) {
        setError("하자 상세는 500자까지 입력해 주세요.");
        return;
      }
      resaleCondition = { level: resaleLevel };
      if (defectDetails.trim()) resaleCondition.details = defectDetails.trim();
      if (resaleLevel === "functional" && repairQuote.trim()) {
        const amount = parseWonInput(repairQuote);
        if (amount === undefined) {
          setError(
            "확인한 수리 견적은 0원부터 100억 원까지 원 단위로 입력해 주세요.",
          );
          return;
        }
        resaleCondition.repairCostWon = amount;
      }
    } else if (resaleLevel === "none") {
      resaleCondition = { level: "none" };
    }
    const profile: DeviceProfile = {
      grade,
      usage: usage.trim(),
      issues: issues.trim(),
      inputMethod:
        device.profile?.inputMethod ?? device.receipt?.kind ?? "manual",
      checkedAt: today(),
      preparation: [...preparation],
    };
    if (storage.trim()) profile.storageGB = Number(storage.trim());
    if (battery.trim()) profile.batteryHealth = Number(battery.trim());
    if (resaleCondition) profile.resaleCondition = resaleCondition;
    if (device.profile?.resaleComparable)
      profile.resaleComparable = device.profile.resaleComparable;
    if (!validateProfile(profile)) {
      setError(
        "용량은 1~16,384GB, 배터리는 0~100%로 확인해 주세요. 사용 목적은 500자, 불편 사항은 1,000자까지 저장할 수 있어요.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = { ...device, profile, demo: false };
      await onUpdate(updated);
      if (drafts.get(device.id) === draft) drafts.set(device.id);
      notify("기기 상태와 판매 준비 기록을 저장했어요.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "저장하지 못했어요. 입력 내용은 유지했으니 다시 시도해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 6 }}>
        <Txt size={19} weight="700">
          기기 상태와 판매 준비
        </Txt>
        <Txt size={15} color={C.muted}>
          직접 확인한 기기 상태와 하자를 저장하면 중고 판매가 추천에서 참고할 수
          있어요.
        </Txt>
      </View>
      <View
        style={{ padding: 14, backgroundColor: C.bg, borderRadius: 12, gap: 6 }}
      >
        {saved ? (
          <>
            <Txt size={15} weight="600">
              저장한 상태: {grades[saved.grade]}
            </Txt>
            <Txt size={15} color={C.muted}>
              용량{" "}
              {saved.storageGB === undefined
                ? "확인 전"
                : `${saved.storageGB}GB`}{" "}
              · 배터리{" "}
              {saved.batteryHealth === undefined
                ? "확인 전"
                : `${saved.batteryHealth}%`}{" "}
              · 판매 준비 {saved.preparation?.length ?? 0}/
              {preparationSteps.length}
            </Txt>
            <Txt size={14} color={C.muted}>
              확인일{" "}
              {saved.checkedAt ? displayDate(saved.checkedAt) : "기록 없음"}
            </Txt>
            <Txt size={15}>
              판매 전 하자 ·{" "}
              {saved.resaleCondition
                ? resaleConditionLabels[saved.resaleCondition.level]
                : "아직 확인하지 않음"}
            </Txt>
            {onResale && (
              <Button
                small
                variant="secondary"
                disabled={busy || dirty}
                onPress={onResale}
              >
                중고 판매가 추천 보기
              </Button>
            )}
          </>
        ) : (
          <Txt size={15} color={C.muted}>
            기기 상태 기록을 아직 저장하지 않았어요.
          </Txt>
        )}
        {dirty ? (
          <>
            <Txt size={15} color={C.blue}>
              변경한 내용은 아직 저장하지 않았어요.
            </Txt>
            <Txt size={14} color={C.muted}>
              상세 창을 닫거나 다른 화면으로 이동해도 이 기기에서 이어 쓸 수
              있어요. 앱을 종료하거나 새로고침하기 전에는 저장해 주세요.
            </Txt>
            <Button
              small
              variant="ghost"
              disabled={busy}
              onPress={() => {
                drafts.set(device.id);
                setError("");
              }}
            >
              이 기기의 미저장 입력 버리기
            </Button>
          </>
        ) : null}
      </View>
      <Row style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
        <Field
          label="저장 용량 (GB, 선택)"
          value={storage}
          onChange={(value) => edit({ storage: value })}
          number
          placeholder="예: 256"
          hint="1~16,384GB. 모르면 비워 두세요."
        />
        <Field
          label="배터리 성능 (%, 선택)"
          value={battery}
          onChange={(value) => edit({ battery: value })}
          number
          placeholder="예: 87"
          hint="기기 설정에서 확인한 0~100% 값만 입력해 주세요."
        />
      </Row>
      <Choices
        label="참고가격을 비교할 상태 등급"
        value={grade}
        onChange={(value) => edit({ grade: value })}
        options={Object.entries(grades).map(([value, label]) => ({
          value: value as DeviceProfile["grade"],
          label,
        }))}
      />
      <View style={{ gap: 10 }}>
        <Choices
          label="판매 전에 확인한 하자"
          value={resaleLevel}
          onChange={(value) => {
            if (value !== resaleLevel)
              edit({ resaleLevel: value, repairQuote: "" });
          }}
          options={resaleOptions}
        />
        <Txt size={14} color={C.muted}>
          여러 하자가 있다면 사용에 가장 큰 영향을 주는 항목을 선택해 주세요.
        </Txt>
        {hasDefect && (
          <Field
            label="하자 상세 (선택)"
            value={defectDetails}
            onChange={(value) => edit({ defectDetails: value })}
            multiline
            placeholder="예: 스페이스바가 가끔 두 번 눌리고 오른쪽 모서리에 흠집이 있어요."
            hint={`${defectDetails.length}/500자`}
          />
        )}
        {resaleLevel === "functional" && (
          <Field
            label="확인한 수리 견적 (원, 선택)"
            value={repairQuote}
            onChange={(value) => edit({ repairQuote: value })}
            number
            placeholder="예: 35,000"
            hint="현재 하자에 대해 안내받은 견적 합계를 입력해 주세요. 견적을 받기 전이라면 비워 두세요."
          />
        )}
      </View>
      <Field
        label="사용 목적 (선택)"
        value={usage}
        onChange={(value) => edit({ usage: value })}
        multiline
        hint={`${usage.length}/500자 · 예: 수업 자료 확인, 통화`}
      />
      <Field
        label="고장·불편 사항 (선택)"
        value={issues}
        onChange={(value) => edit({ issues: value })}
        multiline
        hint={`${issues.length}/1,000자 · 직접 겪은 증상을 기록해 주세요.`}
      />
      <View style={{ gap: 10 }}>
        <Txt size={16} weight="700">
          판매·양도 준비 체크리스트
        </Txt>
        <Txt size={15} color={C.muted}>
          계정 해제와 초기화는 제조사 공식 절차를 확인하고 진행해 주세요.
          체크만으로 기기의 설정이 바뀌지는 않아요.
        </Txt>
        {preparationSteps.map((step) => {
          const checked = preparation.includes(step.id);
          return (
            <Pressable
              key={step.id}
              accessibilityRole="checkbox"
              aria-checked={checked}
              aria-disabled={busy}
              accessibilityLabel={step.label}
              accessibilityState={{ checked, disabled: busy }}
              disabled={busy}
              onPress={() => toggle(step.id)}
              {...(Platform.OS === "web"
                ? {
                    onKeyDown: (event: React.KeyboardEvent) => {
                      // RN Web already handles Enter, but checkbox roles need an
                      // explicit Space action to avoid scrolling instead of toggling.
                      if (event.key === " " || event.key === "Spacebar") {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!busy && !event.repeat) toggle(step.id);
                      }
                    },
                  }
                : {})}
              style={({ pressed }) => ({
                padding: 13,
                borderWidth: 1,
                borderColor: checked ? "#BACFFC" : C.line,
                borderRadius: 10,
                backgroundColor: pressed || checked ? C.softBlue : C.white,
              })}
            >
              <Row style={{ gap: 10 }}>
                <View
                  style={{
                    width: 21,
                    height: 21,
                    borderWidth: 1,
                    borderRadius: 5,
                    borderColor: checked ? C.blue : "#A5ADB8",
                    backgroundColor: checked ? C.blue : C.white,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {checked ? (
                    <Icon name="check" size={15} color="white" />
                  ) : null}
                </View>
                <Txt size={15} style={{ flex: 1 }}>
                  {step.label}
                </Txt>
              </Row>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <View
          accessibilityRole="alert"
          style={{ padding: 13, backgroundColor: "#FFF0F1", borderRadius: 10 }}
        >
          <Txt size={15} color="#C04F57">
            {error}
          </Txt>
        </View>
      ) : null}
      <View style={{ alignSelf: "flex-start" }}>
        <Button disabled={busy || (Boolean(saved) && !dirty)} onPress={save}>
          {busy ? "저장 중…" : "기기 상태·판매 준비 저장"}
        </Button>
      </View>
    </View>
  );
}
