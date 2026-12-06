import {
  coverageItems,
  daysUntil,
  today,
  type Device,
  type Receipt,
} from "./domain.ts";

export function hasPurchaseEvidence(receipt?: Receipt): boolean {
  return (
    receipt?.kind !== "label" &&
    Boolean(receipt?.text?.trim() || receipt?.uri?.trim())
  );
}

export type CareAction = {
  device: Device;
  kind: "expiring" | "warranty-check" | "receipt";
  title: string;
  description: string;
  days?: number;
};

/** One next step per real device, ordered by urgency. Never treats a sample as a task. */
export function deriveCareActions(
  devices: Device[],
  now = today(),
): CareAction[] {
  const actions: CareAction[] = [];
  for (const device of devices) {
    if (device.demo) continue;
    const coverage = coverageItems(device);
    const expiring = coverage
      .filter((item) => item.state !== "needs-check")
      .map((item) => ({ item, days: daysUntil(item.expiry, now) }))
      .filter(
        (entry): entry is typeof entry & { days: number } =>
          entry.days !== undefined && entry.days >= 0 && entry.days <= 30,
      )
      .sort((a, b) => a.days - b.days)[0];
    if (expiring) {
      const { item, days } = expiring;
      const timing =
        days === 0 ? "오늘 만료 예정이에요." : `${days}일 뒤 만료 예정이에요.`;
      actions.push({
        device,
        kind: "expiring",
        title: "보증 만료 전에 확인해 주세요",
        description: `${item.item}${item.state === "estimated" ? " 예상" : ""} 보증이 ${timing} 공식 보증 상태와 필요한 점검을 확인해 주세요.`,
        days,
      });
    } else if (
      !coverage.length ||
      coverage.some((item) => item.state === "needs-check")
    ) {
      actions.push({
        device,
        kind: "warranty-check",
        title: "공식 보증을 확인해 주세요",
        description:
          "구매 국가와 모델에 따라 보증 조건이 달라요. 제조사에서 조회한 내용을 기기 상세에 기록해 주세요.",
      });
    } else if (!hasPurchaseEvidence(device.receipt)) {
      actions.push({
        device,
        kind: "receipt",
        title: "구매 증빙을 보관해 주세요",
        description:
          "영수증 사진이나 주문내역 원문을 추가하면 AS가 필요할 때 구매 정보를 확인할 수 있어요.",
      });
    }
  }
  const priority = { expiring: 0, "warranty-check": 1, receipt: 2 };
  return actions.sort(
    (a, b) =>
      priority[a.kind] - priority[b.kind] || (a.days ?? 0) - (b.days ?? 0),
  );
}
