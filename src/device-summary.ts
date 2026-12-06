import {
  categories,
  displayDate,
  displayPurchaseDate,
  displayPurchasePrice,
  isDate,
  money,
  today,
  type Device,
} from "./domain.ts";
import { preparationSteps, resaleConditionLabels } from "./profile.ts";

export type DeviceSummaryOptions = {
  includeSerial?: boolean;
  includeAmounts?: boolean;
  includeNotes?: boolean;
};
function safeSourceLabel(source: string): string {
  if (!source) return "기록 없음";
  try {
    const url = new URL(source);
    const officialHosts = new Set([
      "www.samsungsvc.co.kr",
      "www.lge.co.kr",
      "www.apple.com",
      "support.apple.com",
      "checkcoverage.apple.com",
      "www.dell.com",
      "support.hp.com",
    ]);
    return url.protocol === "https:" && officialHosts.has(url.hostname)
      ? `${url.hostname} · 상세 주소 제외`
      : "사용자 지정 출처 · 주소 제외";
  } catch {
    return "사용자 지정 출처 · 주소 제외";
  }
}

export function deviceSummaryFilename(now = today()) {
  if (!isDate(now)) throw new Error("요약 기준일이 올바르지 않습니다.");
  return `carefolio-device-summary-${now}.txt`;
}

/** A privacy-scoped text snapshot of one saved device; never an inspection report. */
export function buildDeviceSummary(
  device: Device,
  options: DeviceSummaryOptions = {},
  now = today(),
): string {
  if (!isDate(now)) throw new Error("요약 기준일이 올바르지 않습니다.");
  const lines = [
    "케어폴리오 기기 요약",
    `작성 기준일: ${displayDate(now)}`,
    "사용자가 저장한 기록을 정리한 자료입니다. 실제 점검 결과와 최종 보증·서비스 대상 여부는 제조사에서 확인해 주세요.",
    device.demo ? "자료 구분: 시연용 샘플 기록" : "자료 구분: 사용자 저장 기록",
    "",
    "[기기 정보]",
    `모델명: ${device.model || "기록 없음"}`,
    `제조사: ${device.brand}`,
    `제품 종류: ${categories[device.category]}`,
    `구매 국가: ${device.country || "기록 없음"}`,
    `구매 상태: ${{ new: "새 제품", used: "중고 제품", refurbished: "리퍼 제품" }[device.condition]}`,
    `구매일: ${displayPurchaseDate(device)}`,
  ];
  if (device.deliveryDate)
    lines.push(`배송일: ${displayDate(device.deliveryDate)}`);
  if (options.includeSerial)
    lines.push(`일련번호: ${device.serial || "기록 없음"}`);
  if (options.includeAmounts)
    lines.push(`구매 금액: ${displayPurchasePrice(device)}`);
  const material =
    device.receipt?.kind ?? (device.receipt ? "receipt" : undefined);
  lines.push(
    `입력 자료 종류: ${material ? { receipt: "영수증", order: "주문내역", label: "제품 라벨 · 구매 증빙 별도 확인", manual: "직접 입력" }[material] : "기록 없음"}`,
  );

  lines.push("", "[저장한 기기 상태]");
  const profile = device.profile;
  if (!profile) lines.push("상태 정보 기록 없음");
  else {
    lines.push(
      `저장 용량: ${profile.storageGB === undefined ? "기록 없음" : `${profile.storageGB}GB`}`,
      `배터리 성능: ${profile.batteryHealth === undefined ? "기록 없음" : `${profile.batteryHealth}%`}`,
      `외관: ${{ good: "양호", fair: "사용감 있음", damaged: "파손·손상 있음", unknown: "알 수 없음" }[profile.grade]}`,
      `사용자 상태 확인일: ${profile.checkedAt ? displayDate(profile.checkedAt) : "기록 없음"}`,
    );
    if (profile.resaleCondition) {
      const condition = profile.resaleCondition;
      lines.push(`판매 전 하자: ${resaleConditionLabels[condition.level]}`);
      if (options.includeNotes && condition.details)
        lines.push(`하자 상세: ${condition.details}`);
      if (options.includeAmounts && condition.repairCostWon !== undefined)
        lines.push(`확인한 수리 견적: ${money(condition.repairCostWon)}원`);
    }
    if (options.includeNotes)
      lines.push(
        `사용 목적: ${profile.usage || "기록 없음"}`,
        `고장·증상 메모: ${profile.issues || "기록 없음"}`,
      );
  }

  lines.push("", `[보증 기록 ${device.warranty.length}건]`);
  if (!device.warranty.length) lines.push("저장된 보증 기록 없음");
  for (const warranty of device.warranty) {
    const historical = warranty.reconfirmationRequired === true;
    lines.push(
      `항목: ${warranty.item}`,
      `상태: ${historical ? "이전 공식 확인 기록 · 재확인 필요" : { estimated: "예상 보증 · 제조사 확인 필요", confirmed: "사용자가 공식 조회 후 저장한 보증", "needs-check": "확인 필요" }[warranty.state]}`,
      `${historical ? "이전 시작일" : "기록된 시작일"}: ${displayDate(warranty.start)}`,
      `${historical ? "이전 만료일" : warranty.state === "estimated" ? "예상 만료일" : "기록된 만료일"}: ${displayDate(warranty.expiry)}`,
      `${historical ? "이전 확인일" : warranty.state === "confirmed" ? "사용자 확인일" : "정책·기록 확인일"}: ${displayDate(warranty.checkedAt)}`,
      `저장된 근거: ${safeSourceLabel(warranty.source)}`,
    );
    if (options.includeNotes)
      lines.push(`보증 메모: ${warranty.note || "기록 없음"}`);
  }

  lines.push("", `[수리 기록 ${device.repairs.length}건]`);
  if (!device.repairs.length) lines.push("저장된 수리 기록 없음");
  device.repairs.forEach((repair, index) => {
    lines.push(`${index + 1}. 수리일: ${displayDate(repair.date)}`);
    if (repair.warrantyExpiry)
      lines.push(
        `사용자 저장 수리 후 보증 만료일: ${displayDate(repair.warrantyExpiry)}`,
      );
    if (options.includeAmounts)
      lines.push(`수리 비용: ${money(repair.cost)}원`);
    if (options.includeNotes)
      lines.push(
        `교체 부품·증상: ${repair.part || "기록 없음"}`,
        `수리 메모: ${repair.note || "기록 없음"}`,
      );
  });

  const comparisons = device.comparisons ?? [];
  lines.push("", `[저장한 비용 비교 ${comparisons.length}건]`);
  comparisons.forEach((comparison, index) => {
    lines.push(
      `${index + 1}. 비교일: ${displayDate(comparison.date)} · ${comparison.replacementType === "new" ? "새 제품" : "중고 제품"} 비교`,
    );
    if (options.includeAmounts)
      lines.push(
        `비교 입력값: 수리 ${money(comparison.repair)}원 · 교체 제품 ${money(comparison.replacement)}원 · 예상 판매 ${money(comparison.resale)}원`,
      );
    if (options.includeNotes)
      lines.push(
        `비교 사유: ${comparison.reason || "기록 없음"}`,
        `비교 출처 메모: ${comparison.source || "기록 없음"}`,
      );
  });

  lines.push(
    "",
    "[사용자가 기록한 판매 준비 체크]",
    "체크 없음은 미완료 판정이 아니라 저장된 체크 기록이 없다는 뜻입니다.",
  );
  for (const step of preparationSteps) {
    const checked = profile?.preparation?.includes(step.id) === true;
    lines.push(
      `${checked ? "[x]" : "[ ]"} ${step.label}${checked ? " · 사용자 체크" : " · 체크 기록 없음"}`,
    );
  }
  lines.push(
    "",
    "내보낸 항목: 기본 기기·상태·보증·수리 날짜와 저장된 체크 기록",
    `추가 선택: 일련번호 ${options.includeSerial ? "포함" : "제외"} · 금액 ${options.includeAmounts ? "포함" : "제외"} · 자유 입력 메모 ${options.includeNotes ? "포함" : "제외"}`,
    "영수증·라벨 원본 사진과 원문은 이 요약에 포함하지 않습니다.",
  );
  return `${lines.join("\n")}\n`;
}
