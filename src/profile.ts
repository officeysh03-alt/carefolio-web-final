export const preparationSteps = [
  {
    id: "backup",
    label: "사진·연락처 등 필요한 정보를 백업하고 복원 가능 여부 확인",
  },
  { id: "accounts", label: "제조사 안내에 따라 계정·기기 잠금 해제" },
  { id: "erase", label: "백업 확인 후 개인 정보 삭제·초기화" },
  { id: "sim", label: "유심·외장 메모리 및 통신 계약 확인" },
  { id: "records", label: "제품 상태 사진·구매 증빙·수리 이력 정리" },
] as const;

export type PreparationId = (typeof preparationSteps)[number]["id"];
export const resaleConditionLabels = {
  none: "확인한 하자 없음",
  cosmetic: "외관 하자",
  functional: "일부 기능 이상",
  broken: "정상 사용 불가",
} as const;
export type ResaleConditionLevel = keyof typeof resaleConditionLabels;
export type ResaleCondition = {
  level: ResaleConditionLevel;
  details?: string;
  repairCostWon?: number;
};
export type ProfileGrade = "good" | "fair" | "damaged" | "unknown";
export type ResaleComparable = {
  identityKey: string;
  grade: ProfileGrade;
  priceWon: number;
  checkedAt: string;
  referenceId?: string;
};
export type DeviceProfile = {
  storageGB?: number;
  batteryHealth?: number;
  grade: ProfileGrade;
  usage: string;
  issues: string;
  inputMethod: "receipt" | "order" | "label" | "manual";
  checkedAt?: string;
  preparation?: PreparationId[];
  resaleCondition?: ResaleCondition;
  resaleComparable?: ResaleComparable;
};

export const defaultProfile: DeviceProfile = {
  grade: "unknown",
  usage: "",
  issues: "",
  inputMethod: "manual",
  preparation: [],
};
const profileGrades: ProfileGrade[] = ["good", "fair", "damaged", "unknown"];

function validResaleComparable(input: unknown): input is ResaleComparable {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const { identityKey, grade, priceWon, checkedAt, referenceId } = input as ResaleComparable;
  return (
    typeof identityKey === "string" &&
    identityKey.length <= 320 &&
    identityKey.trim().length > 0 &&
    profileGrades.includes(grade) &&
    Number.isSafeInteger(priceWon) &&
    priceWon > 0 &&
    priceWon <= 1e9 &&
    validDate(checkedAt) &&
    (referenceId === undefined || (typeof referenceId === "string" && !!referenceId.trim() && referenceId.length <= 200))
  );
}

function validResaleCondition(input: unknown): input is ResaleCondition {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const { level, details, repairCostWon } = input as ResaleCondition;
  if (typeof level !== "string" || !Object.hasOwn(resaleConditionLabels, level))
    return false;
  if (level === "none")
    return details === undefined && repairCostWon === undefined;
  return (
    (details === undefined ||
      (typeof details === "string" && details.length <= 500)) &&
    (repairCostWon === undefined ||
      (Number.isSafeInteger(repairCostWon) &&
        repairCostWon >= 0 &&
        repairCostWon <= 1e10))
  );
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1900 &&
    year <= 2200 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateProfile(input: unknown): input is DeviceProfile {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const profile = input as DeviceProfile;
  return (
    profileGrades.includes(profile.grade) &&
    ["receipt", "order", "label", "manual"].includes(profile.inputMethod) &&
    typeof profile.usage === "string" &&
    profile.usage.length <= 500 &&
    typeof profile.issues === "string" &&
    profile.issues.length <= 1000 &&
    (profile.resaleCondition === undefined ||
      validResaleCondition(profile.resaleCondition)) &&
    (profile.resaleComparable === undefined ||
      validResaleComparable(profile.resaleComparable)) &&
    (profile.storageGB === undefined ||
      (Number.isInteger(profile.storageGB) &&
        profile.storageGB >= 1 &&
        profile.storageGB <= 16384)) &&
    (profile.batteryHealth === undefined ||
      (Number.isFinite(profile.batteryHealth) &&
        profile.batteryHealth >= 0 &&
        profile.batteryHealth <= 100)) &&
    (profile.checkedAt === undefined || validDate(profile.checkedAt)) &&
    (profile.preparation === undefined ||
      (Array.isArray(profile.preparation) &&
        new Set(profile.preparation).size === profile.preparation.length &&
        profile.preparation.every((id) =>
          preparationSteps.some((step) => step.id === id),
        )))
  );
}
