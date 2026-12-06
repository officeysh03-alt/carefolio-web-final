export class InvalidStoredRecordError extends Error {
  readonly record: unknown;
  constructor(record: unknown, cause: unknown) {
    super(
      "저장된 기록 형식에 오류가 있어 불러오지 못했어요. 현재 기록은 브라우저에 보존되어 있어요.",
      { cause },
    );
    this.name = "InvalidStoredRecordError";
    this.record = record;
  }
}

export class StorageConflictError extends Error {
  constructor() {
    super(
      "다른 탭에서 기록이 변경되어 저장하지 않았어요. 입력 내용을 복사한 뒤 새로고침하고 다시 시도해 주세요.",
    );
    this.name = "StorageConflictError";
  }
}
