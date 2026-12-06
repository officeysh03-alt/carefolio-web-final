import React, { useRef, useState } from "react";
import { View } from "react-native";
import { displayDate, isDate, today, type Receipt } from "./domain";
import {
  MAX_PAPER_WARRANTY_MONTHS,
  paperWarrantyEstimate,
  type PaperReceiptDetails,
} from "./paper-receipt";
import { ReceiptAttachment } from "./ReceiptAttachment";
import type { RegistrationDraft } from "./registration-draft";
import { Button, C, Field, Row, Txt } from "./ui";

type PaperFields = NonNullable<RegistrationDraft["paperFields"]>;
export function paperWarrantyLabel(details: PaperReceiptDetails) {
  const estimate = paperWarrantyEstimate(details);
  if (!estimate) return "";
  const basis = estimate.basis === "period" ? "입력한 기간 기준" : "국내 신품 기준";
  return `${basis} 예상 보증 만료일 ${estimate.expiry}`;
}

export function PaperReceiptSummary({ details }: { details: PaperReceiptDetails }) {
  const warranty = paperWarrantyLabel(details);
  return (
    <View style={{ gap: 4 }}>
      {details.productName ? <Txt weight="700">{details.productName}</Txt> : null}
      {details.purchaseDate ? <Txt>구매일 {details.purchaseDate}</Txt> : null}
      {details.warrantyMonths ? <Txt>보증기간 {details.warrantyMonths}개월</Txt> : null}
      <Txt size={16} color={warranty ? C.green : C.muted}>
        {warranty || "예상 보증 만료일 확인 필요 · 구매일과 보증서의 기간을 입력할 수 있어요."}
      </Txt>
    </View>
  );
}

export function paperFieldsFromDetails(
  details?: PaperReceiptDetails,
): PaperFields {
  return {
    name: details?.productName ?? "",
    date: details?.purchaseDate ?? "",
    months: details?.warrantyMonths?.toString() ?? "",
  };
}

export function PaperReceiptForm({
  receipt,
  initialDetails,
  fields,
  onFieldsChange,
  onSave,
  onBack,
  saveLabel = "사진 정보 저장",
}: {
  receipt: Receipt;
  initialDetails?: PaperReceiptDetails;
  fields?: PaperFields;
  onFieldsChange?: (fields: PaperFields) => void;
  onSave: (details: PaperReceiptDetails) => Promise<void>;
  onBack: () => void;
  saveLabel?: string;
}) {
  const [localFields, setLocalFields] = useState(() =>
    paperFieldsFromDetails(initialDetails),
  );
  const values = fields ?? localFields;
  const { name, date, months } = values;
  function change(key: keyof PaperFields, value: string) {
    (onFieldsChange ?? setLocalFields)({ ...values, [key]: value });
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const purchaseDate = date.trim();
  const monthsText = months.trim();
  const details: PaperReceiptDetails = {
    productName: name.trim() || undefined,
    purchaseDate: purchaseDate || undefined,
    warrantyMonths: monthsText ? Number(monthsText) : undefined,
  };
  const dateInvalid =
    !!purchaseDate && (!isDate(purchaseDate) || purchaseDate > today());
  const monthsInvalid =
    !!monthsText &&
    (!/^\d+$/.test(monthsText) ||
      Number(monthsText) < 1 ||
      Number(monthsText) > MAX_PAPER_WARRANTY_MONTHS);
  const estimate =
    dateInvalid || monthsInvalid ? undefined : paperWarrantyEstimate(details);

  async function save() {
    if (saving.current) return;
    if (dateInvalid) {
      setError("구매일은 오늘까지의 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.");
      return;
    }
    if (monthsInvalid) {
      setError(
        `보증 기간은 1~${MAX_PAPER_WARRANTY_MONTHS}개월 사이의 정수로 입력해 주세요.`,
      );
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave(details);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "사진 정보를 저장하지 못했어요.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 16 }}>
      <ReceiptAttachment receipt={receipt} height={200} zoomable />
      <Txt size={15} color={C.muted}>
        영수증 원본에서 제품명과 구매일을 대조해 주세요. 모델번호의 영문 B와 숫자 8처럼 모양이 비슷한 글자는 잘못 읽힐 수 있어요.
      </Txt>
      <Field
        label="제품명"
        value={name}
        onChange={(value) => change("name", value)}
        placeholder="영수증에 적힌 제품명"
        hint={!name.trim() ? "제품명이 비어 있어요. 원본에서 확인한 이름을 입력하거나 사진만 보관할 수 있어요." : undefined}
      />
      <Row style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
        <Field
          label="구매일"
          value={date}
          onChange={(value) => change("date", value)}
          placeholder="YYYY-MM-DD"
          hint={!purchaseDate ? "구매일이 비어 있어요. 보증 만료일을 계산하려면 영수증의 거래 날짜를 입력해 주세요." : undefined}
        />
        <Field
          label="보증 기간 (개월)"
          value={months}
          onChange={(value) => change("months", value)}
          number
          placeholder="예: 24"
          hint="제품 보증서에서 확인한 기간을 입력해 주세요."
        />
      </Row>
      <View
        style={{
          gap: 4,
          padding: 14,
          backgroundColor: C.softBlue,
          borderRadius: 11,
        }}
      >
        <Txt size={16} weight="700">
          {estimate
            ? `${estimate.basis === "policy" ? "국내 신품 기준" : "입력한 기간 기준"} 예상 보증 만료일 · ${displayDate(estimate.expiry)}`
            : "예상 보증 만료일 · 확인 필요"}
        </Txt>
        <Txt size={15} color={C.muted}>
          {estimate?.basis === "policy"
            ? "국내에서 새 제품으로 구매한 경우의 본체 기준이에요. 실제 적용 조건은 보증서에서 확인해 주세요."
            : estimate
              ? "입력한 구매일과 보증 기간을 기준으로 계산했어요."
              : "구매일과 제품명을 확인해 주세요. 적용할 제조사 기준을 알 수 없으면 보증서에 적힌 기간을 입력해 주세요."}
        </Txt>
      </View>
      {error ? (
        <View accessibilityRole="alert">
          <Txt size={16} color="#983832">
            {error}
          </Txt>
        </View>
      ) : null}
      <Row style={{ flexWrap: "wrap", justifyContent: "space-between" }}>
        <Button onPress={onBack} disabled={busy} variant="secondary">
          돌아가기
        </Button>
        <Button onPress={save} disabled={busy} icon="check">
          {busy ? "저장 중…" : saveLabel}
        </Button>
      </Row>
    </View>
  );
}
