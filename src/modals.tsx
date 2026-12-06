import { ReceiptEditor } from "./ReceiptEditor";
import { PaperReceiptForm, PaperReceiptSummary, paperFieldsFromDetails } from "./PaperReceiptForm";
import type { RegistrationDraft } from "./registration-draft";
import {
  inspectPaperReceipt,
  isPaperReceipt,
  mergePaperReceiptDetails,
  type PaperReceiptDetails,
} from "./paper-receipt";
import { isPdfReceipt, ReceiptAttachment } from "./ReceiptAttachment";
import { DeviceProfilePanel } from "./DeviceProfilePanel";
import type { ProfileDrafts } from "./profile-drafts";
import { ProductResearchPanel } from "./ProductResearchPanel";
import type { ResaleComparable } from "./profile";
import type { ReferencePrice } from "./reference-prices";
import { knownReceiptModel, type CurrentPolicy } from "./product-research";
import { getProductSupport } from "./product-support";
import { DeviceSummaryExport } from "./DeviceSummaryExport";
import { normalizeCountry } from "./domain";
import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import {
  View,
  ScrollView,
  Modal,
  Pressable,
  Platform,
  Linking,
  useWindowDimensions,
  type TextInput,
} from "react-native";
import {
  C,
  Txt,
  Icon,
  Button,
  Row,
  Field,
  Choices,
  Badge,
  ProductArt,
  Empty,
} from "./ui";
import {
  brands,
  categories,
  warrantiesAfterEdit,
  isRecognizedPhoneModel,
  validateDevice,
  uid,
  today,
  isDate,
  displayDate,
  displayPurchaseDate,
  displayPurchasePrice,
  money,
  parseWonInput,
  support,
  warrantyStatus,
  type Device,
  type Receipt,
  type Category,
  type Repair,
} from "./domain";
import { pickReceipt, deleteReceipt, exportText, exportReceiptOriginal } from "./files";
import { recognizeReceipt } from "./ocr";
import { normalizeIntake, type InputMethod } from "./intake";
import { nonDeviceReceiptReason } from "./receipt-eligibility";
export function Sheet({
  children,
  title,
  subtitle,
  onClose,
  onShow,
  wide = false,
}: {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onShow?: () => void;
  wide?: boolean;
}) {
  const { width, height } = useWindowDimensions();
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      accessibilityLabel={title}
      onRequestClose={onClose}
      onShow={onShow}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(23,36,58,0.35)",
          alignItems: "center",
          justifyContent: "center",
          padding: width < 600 ? 12 : 24,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: wide ? 750 : 620,
            maxHeight: height - 40,
            backgroundColor: C.white,
            borderRadius: 21,
            overflow: "hidden",
            boxShadow: "0 20px 70px rgba(21,39,65,0.18)",
          }}
        >
          <Row
            style={{
              paddingHorizontal: 25,
              paddingTop: 23,
              paddingBottom: 20,
              justifyContent: "space-between",
              borderBottomWidth: 1,
              borderColor: C.line,
            }}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <Txt size={23} weight="700" style={{ letterSpacing: -0.6 }}>
                {title}
              </Txt>
              {subtitle ? (
                <Txt size={15} color={C.muted}>
                  {subtitle}
                </Txt>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="닫기"
              onPress={onClose}
              style={{ padding: 9, borderRadius: 10, backgroundColor: C.bg }}
            >
              <Icon name="close" />
            </Pressable>
          </Row>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 25, gap: 20 }}
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
export function Register({
  onClose,
  onSave,
  onArchivePhoto,
  notify,
  initial,
  reviewReceipt = false,
  focusModel = false,
  draft,
  onDraftChange,
}: {
  onClose: () => void;
  onSave: (d: Device) => Promise<void>;
  onArchivePhoto: (
    receipt: Receipt,
    details?: PaperReceiptDetails,
  ) => Promise<void>;
  notify: (s: string) => void;
  initial?: Device;
  reviewReceipt?: boolean;
  focusModel?: boolean;
  draft?: RegistrationDraft;
  onDraftChange?: (draft: RegistrationDraft | null) => void;
}) {
  const [values, setValues] = useState<RegistrationDraft>(() => {
    if (!initial && draft) return draft;
    return {
      step: initial ? 2 : 1,
      mode: initial?.receipt?.kind === "label" ? "label" : "photo",
      sourceKind: initial?.receipt?.kind ?? "receipt",
      receipt: initial?.receipt,
      text: initial?.receipt?.text ?? "",
      readFailed: false,
      paperIssue: "",
      parseNote: "",
      name: initial?.name ?? "",
      model: initial?.model ?? "",
      brand: initial?.brand ?? "기타",
      category: initial?.category ?? "other",
      purchaseDate: initial?.purchaseDate ?? "",
      purchaseDateUnknown: Boolean(initial?.purchaseDateUnknown),
      deliveryDate: initial?.deliveryDate ?? "",
      store: initial?.store ?? "",
      price:
        initial && !initial.purchasePriceUnknown ? String(initial.price) : "",
      purchasePriceUnknown: Boolean(initial?.purchasePriceUnknown),
      serial: initial?.serial ?? "",
      country: initial?.country ?? "대한민국",
      condition: initial?.condition ?? "new",
    };
  });
  const {
    step,
    mode,
    sourceKind,
    receipt,
    text,
    readFailed,
    paperFields,
    paperIssue,
    parseNote,
    name,
    model,
    brand,
    category,
    purchaseDate,
    purchaseDateUnknown,
    deliveryDate,
    store,
    price,
    purchasePriceUnknown,
    serial,
    country,
    condition,
  } = values;
  const [modelEntry, setModelEntry] = useState<"closed" | "visible" | "focused">(
    () => (focusModel ? "focused" : model.trim() ? "visible" : "closed"),
  );
  const modelInput = useRef<TextInput>(null);
  function setField<K extends keyof RegistrationDraft>(
    key: K,
    value: RegistrationDraft[K],
  ) {
    setValues((previous) =>
      previous[key] === value ? previous : { ...previous, [key]: value },
    );
  }
  const lastValues = useRef(values);
  const hadDraft = useRef(Boolean(!initial && draft));
  useLayoutEffect(() => {
    if (initial || !onDraftChange || lastValues.current === values) return;
    lastValues.current = values;
    // Visiting a step or changing the input method by itself is not an unfinished entry.
    const hasInput = Boolean(
      receipt ||
      text ||
      name ||
      model ||
      purchaseDate ||
      deliveryDate ||
      store ||
      price ||
      serial ||
      purchaseDateUnknown ||
      purchasePriceUnknown ||
      brand !== "기타" ||
      category !== "other" ||
      country !== "대한민국" ||
      condition !== "new",
    );
    if (hasInput || hadDraft.current) onDraftChange(hasInput ? values : null);
    hadDraft.current = hasInput;
  }, [values, initial, onDraftChange]);
  const paperPhoto = mode === "photo" && isPaperReceipt(receipt);
  const paperWorkflow = paperPhoto && (!initial || step === 1 || Boolean(paperFields));
  const archiveSaving = useRef(false);
  const acceptsPdf = Platform.OS === "web" && mode === "photo";
  const pickerVersion = useRef(0);
  const fileIssue = useMemo(
    () =>
      paperIssue ||
      (!paperPhoto && receipt?.kind !== "label" && receipt?.text
        ? nonDeviceReceiptReason(receipt.text)
        : undefined),
    [receipt?.kind, receipt?.text, paperIssue, paperPhoto],
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [saveBusy, setSaveBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const pickedFile = useRef<Receipt | undefined>(undefined);
  function discardPickedFile() {
    const previous = pickedFile.current;
    pickedFile.current = undefined;
    if (previous) void deleteReceipt(previous).catch(() => {});
  }
  async function persistPickedFile(write: () => Promise<void>) {
    const pending = pickedFile.current;
    pickedFile.current = undefined;
    try {
      await write();
    } catch (error) {
      if (alive.current && !pickedFile.current) pickedFile.current = pending;
      else if (pending) void deleteReceipt(pending).catch(() => {});
      throw error;
    }
  }
  const ocrAbort = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ocrAbort.current?.abort();
      discardPickedFile();
    };
  }, []);
  function reviewPaper(details: PaperReceiptDetails) {
    setError("");
    setValues((previous) => ({
      ...previous,
      step: 2,
      sourceKind: "receipt",
      paperFields: paperFieldsFromDetails(mergePaperReceiptDetails(receipt?.paperDetails, details)),
    }));
  }
  function applyText(
    source: string,
    method: InputMethod = mode === "label"
      ? "label"
      : mode === "photo"
        ? "receipt"
        : "order",
  ): boolean {
    let normalized;
    try {
      normalized = normalizeIntake(source, method);
    } catch (e) {
      setError(e instanceof Error ? e.message : "입력 원문을 확인해 주세요.");
      return false;
    }
    const issue =
      method === "label" ? undefined : nonDeviceReceiptReason(normalized);
    if (issue) {
      setError(issue);
      setField("step", 1);
      return false;
    }
    setError("");
    const parsed = normalized.fields;
    const missing = [
      !parsed.purchaseDate ? "구매일" : "",
      parsed.price === undefined ? "금액" : "",
      !parsed.name ? "상품명" : "",
    ].filter(Boolean);
    const note = [
      ...normalized.warnings,
      missing.length
        ? `${missing.join("·")}을 확실히 읽지 못했어요. ${initial ? "기존 값은 유지했습니다. " : ""}원문과 해당 항목을 직접 확인해 주세요.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    const product = `${parsed.name ?? ""} ${parsed.model ?? ""}`;
    let nextCategory = initial?.category ?? "other";
    if (/keyboard|키보드/i.test(product)) nextCategory = "keyboard";
    else if (
      /headset|헤드셋|헤드폰|headphones|airpods|에어팟|버즈|buds/i.test(product)
    )
      nextCategory = "audio";
    else if (/book|노트북|gram|그램/i.test(product)) nextCategory = "laptop";
    else if (/ipad|tab|태블릿/i.test(product)) nextCategory = "tablet";
    else if (
      isRecognizedPhoneModel(
        /galaxy|갤럭시|SM-[SAF]\d/i.test(product) ? "Samsung" : "Apple",
        product,
      )
    )
      nextCategory = "phone";
    // Each extraction starts from the saved device, never stale OCR candidates.
    const printed = !parsed.model && parsed.name ? knownReceiptModel(parsed.name) : undefined;
    if (printed && nextCategory === "other") nextCategory = printed.category;
    const nextModel = parsed.model ?? printed?.model ?? initial?.model ?? "";
    setModelEntry(nextModel.trim() ? "visible" : "closed");
    setValues((previous) => ({
      ...previous,
      step: 2,
      sourceKind: method,
      parseNote: note,
      category: nextCategory,
      purchaseDate: parsed.purchaseDate ?? initial?.purchaseDate ?? "",
      purchaseDateUnknown: parsed.purchaseDate
        ? false
        : Boolean(initial?.purchaseDateUnknown),
      price:
        parsed.price !== undefined
          ? String(parsed.price)
          : initial && !initial.purchasePriceUnknown
            ? String(initial.price)
            : "",
      purchasePriceUnknown:
        parsed.price !== undefined
          ? false
          : Boolean(initial?.purchasePriceUnknown),
      store: parsed.store ?? initial?.store ?? "",
      name: parsed.name ?? initial?.name ?? "",
      model: nextModel,
      serial: parsed.serial ?? initial?.serial ?? "",
      brand: normalized.suggestedBrand ?? initial?.brand ?? "기타",
    }));
    return true;
  }
  useEffect(() => {
    if (reviewReceipt && initial?.receipt?.text && !isPaperReceipt(initial.receipt)) {
      applyText(initial.receipt.text, initial.receipt.kind ?? "receipt");
    }
  }, []);
  async function choose(camera = false) {
    if (archiveSaving.current) return;
    const version = ++pickerVersion.current;
    try {
      const r = await pickReceipt(camera, acceptsPdf && !camera);
      if (r && (!alive.current || version !== pickerVersion.current)) {
        await deleteReceipt(r);
      } else if (r) {
        discardPickedFile();
        // The draft store releases replaced native files after the replacement is durable.
        if (initial || !onDraftChange) pickedFile.current = r;
        ocrAbort.current?.abort();
        const kind = mode === "label" ? "label" : "receipt";
        setValues((previous) => ({
          ...previous,
          receipt: { ...r, kind },
          sourceKind: kind,
          readFailed: false,
          paperIssue: "",
          paperFields: undefined,
          text: "",
          parseNote: "",
        }));
        setError("");
      }
    } catch (e) {
      if (alive.current && version === pickerVersion.current)
        setError(e instanceof Error ? e.message : "파일을 선택하지 못했어요.");
    }
  }
  async function ocr(keepForManualEntry = false) {
    if (!receipt?.uri) return;
    ocrAbort.current?.abort();
    const controller = new AbortController();
    ocrAbort.current = controller;
    setBusy(true);
    setError("");
    setProgress(0);
    try {
      const result = await recognizeReceipt(
        receipt.uri,
        (v) => {
          if (alive.current && !controller.signal.aborted) setProgress(v);
        },
        { signal: controller.signal, paperPhoto },
      );
      if (alive.current && !controller.signal.aborted) {
        if (!result?.trim()) {
          setField("readFailed", true);
          setError(
            paperWorkflow
              ? "문자를 읽지 못했어요. 사진만 보관하거나 제품명·구매일을 직접 입력해 주세요."
              : "문자를 읽지 못했어요. 직접 입력으로 등록할 수 있어요.",
          );
        } else if (paperPhoto) {
          setField("readFailed", false);
          const { details, issue } = inspectPaperReceipt(result);
          setField("paperIssue", issue ?? "");
          if (issue) {
            setError(issue);
          } else {
            reviewPaper(details);
          }
        } else {
          setField("readFailed", false);
          setField("text", result);
          setField("receipt", { ...receipt, text: result });
          if (keepForManualEntry) {
            const issue =
              mode === "label" ? undefined : nonDeviceReceiptReason(result);
            if (issue) setError(issue);
            else setField("step", 2);
          } else if (applyText(result))
            notify("읽은 내용을 가져왔어요. 원본과 대조해 주세요.");
        }
      }
    } catch (e) {
      if (alive.current && !controller.signal.aborted) {
        setField("readFailed", true);
        setError(
          e instanceof Error
            ? e.message
            : paperPhoto
              ? "제품명과 구매일을 읽지 못했어요. 직접 입력하거나 사진만 보관해 주세요."
              : "인식에 실패했어요. 직접 입력으로 등록해 주세요.",
        );
      }
    } finally {
      if (ocrAbort.current === controller) {
        ocrAbort.current = undefined;
        if (alive.current) setBusy(false);
      }
    }
  }
  function keepAttachment() {
    if (fileIssue) {
      setError(fileIssue);
      return;
    }
    setError("");
    if (paperPhoto) {
      if (!paperFields) setField("paperFields", paperFieldsFromDetails(receipt?.paperDetails));
      setField("step", 2);
      return;
    }
    if (
      receipt?.uri &&
      sourceKind !== "label" &&
      !receipt.text &&
      !readFailed
    ) {
      void ocr(true);
      return;
    }
    setField("step", 2);
  }
  async function archivePhoto(details?: PaperReceiptDetails) {
    if (!receipt || !paperPhoto || archiveSaving.current) return;
    archiveSaving.current = true;
    ++pickerVersion.current;
    ocrAbort.current?.abort();
    setSaveBusy(true);
    setError("");
    try {
      if (initial) {
        const evidence = { ...receipt, paperDetails: details ?? receipt.paperDetails };
        await persistPickedFile(() => onSave({ ...initial, receipt: evidence }));
        setValues((previous) => ({
          ...previous,
          receipt: evidence,
          paperFields: undefined,
          step: 2,
          text: "",
          parseNote: "",
        }));
        notify("영수증 사진을 보관했어요.");
      } else {
        await persistPickedFile(() => onArchivePhoto({ ...receipt, text: undefined }, details));
      }
    } finally {
      archiveSaving.current = false;
      if (alive.current) setSaveBusy(false);
    }
  }
  function changeMode(next: RegistrationDraft["mode"]) {
    if (next === mode || archiveSaving.current) return;
    ++pickerVersion.current;
    ocrAbort.current?.abort();
    // Manual edits to an existing device retain its saved evidence. A discarded
    // provisional attachment never leaks into another registration method.
    const retained =
      next === "manual" && !reviewReceipt ? initial?.receipt : undefined;
    discardPickedFile();
    setValues((previous) => ({
      ...previous,
      mode: next,
      receipt: retained,
      text: retained?.text ?? "",
      sourceKind:
        retained?.kind ??
        (
          {
            photo: "receipt",
            label: "label",
            text: "order",
            manual: "manual",
          } as const
        )[next],
      readFailed: false,
      paperFields: undefined,
      paperIssue: "",
      parseNote: "",
    }));
    setError("");
  }
  async function save() {
    if (
      (!initial ||
        reviewReceipt ||
        receipt !== initial.receipt ||
        text !== (initial.receipt?.text ?? "")) &&
      sourceKind !== "label" && !isPaperReceipt(receipt)
    ) {
      const issue = fileIssue || nonDeviceReceiptReason(text);
      if (issue) {
        setError(issue);
        setField("step", 1);
        return;
      }
    }
    if (!purchasePriceUnknown && !price.trim()) {
      setError("구매 금액을 입력하거나 ‘구매 금액 모름’을 선택해 주세요.");
      return;
    }
    if (
      !purchasePriceUnknown &&
      !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(price.trim())
    ) {
      setError("구매 금액은 0 이상의 원 단위 숫자로 입력해 주세요.");
      return;
    }
    const raw = {
      name: name.trim(),
      model: model.trim(),
      brand,
      category,
      purchaseDate: purchaseDateUnknown ? "" : purchaseDate,
      purchaseDateUnknown,
      deliveryDate: deliveryDate || undefined,
      store: store.trim(),
      price: purchasePriceUnknown
        ? 0
        : Number(price.trim().replaceAll(",", "")),
      purchasePriceUnknown,
      serial: serial.trim(),
      country: normalizeCountry(country),
      condition,
      receipt: receipt
        ? { ...receipt, kind: sourceKind, text: text.trim() || receipt.text }
        : text.trim()
          ? {
              name:
                sourceKind === "label" ? "제품 라벨.txt" : "온라인 영수증.txt",
              kind: sourceKind,
              text: text.trim(),
              createdAt: today(),
            }
          : undefined,
    };
    const validation = validateDevice(raw);
    if (
      !purchaseDateUnknown &&
      initial?.repairs.some((r) => r.date < raw.purchaseDate)
    ) {
      setError(
        "구매일은 기존 수리 기록보다 늦을 수 없어요. 수리 날짜도 함께 확인해 주세요.",
      );
      return;
    }
    if (validation) {
      setError(validation);
      return;
    }
    if (!country.trim()) {
      setError("구매 국가를 입력해 주세요.");
      return;
    }
    setSaveBusy(true);
    setError("");
    try {
      await persistPickedFile(() =>
        onSave({
          ...raw,
          id: initial?.id ?? uid(),
          warranty: warrantiesAfterEdit(initial, raw),
          repairs: initial?.repairs ?? [],
          demo: false,
          comparisons: initial?.comparisons ?? [],
          profile: initial?.profile,
        }),
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setSaveBusy(false);
    }
  }
  return (
    <Sheet
      title={
        initial
          ? "기기 정보 수정"
          : paperWorkflow
            ? "종이 영수증 보관"
            : "새 기기 등록"
      }
      subtitle={
        paperWorkflow
          ? "사진을 바로 보관하거나 제품명과 구매일을 확인해 보증기한을 기록하세요."
          : step === 1
            ? "영수증에서 시작하거나 직접 입력할 수 있어요."
            : "가져온 정보가 맞는지 확인해 주세요."
      }
      onClose={onClose}
      onShow={focusModel ? () => modelInput.current?.focus() : undefined}
      wide
    >
      <Row style={{ gap: 8 }}>
        {[
          "영수증 가져오기",
          paperWorkflow ? "사진 정보 확인" : "제품 정보 확인",
        ].map((s, i) => (
          <Row key={s} style={{ flex: 1, gap: 7 }}>
            <View
              style={{
                width: 23,
                height: 23,
                borderRadius: 12,
                backgroundColor: step === i + 1 ? C.blue : "#EEF2F6",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Txt
                size={14}
                weight="700"
                color={step === i + 1 ? "white" : C.muted}
              >
                {i + 1}
              </Txt>
            </View>
            <Txt
              size={15}
              color={step === i + 1 ? C.blue : C.muted}
              weight="600"
            >
              {s}
            </Txt>
          </Row>
        ))}
      </Row>
      {step === 1 ? (
        <>
          <Choices
            label="등록 방법"
            options={[
              {
                value: "photo",
                label:
                  Platform.OS === "web" ? "영수증 사진·PDF" : "영수증 사진",
              },
              { value: "text", label: "온라인 영수증 텍스트" },
              { value: "label", label: "제품 라벨" },
              { value: "manual", label: "직접 입력" },
            ]}
            value={mode}
            onChange={changeMode}
          />
          {mode === "photo" || mode === "label" ? (
            <>
              {mode === "label" ? (
                <View style={{ gap: 12 }}>
                  <Field
                    label="제품 라벨 내용"
                    value={text}
                    onChange={(value) => {
                      ocrAbort.current?.abort();
                      setField("text", value);
                      setField("sourceKind", "label");
                    }}
                    multiline
                    placeholder={
                      "제품명: 나의 노트북\n모델명: 16Z90R\n일련번호: ABC123"
                    }
                    hint="제품 라벨은 구매 증빙이 아니에요. 모델·일련번호만 가져오고 구매일·금액은 따로 확인해 주세요."
                  />
                  <Button
                    disabled={!text.trim() || busy}
                    onPress={() => applyText(text, "label")}
                  >
                    라벨 내용 가져오고 확인하기
                  </Button>
                </View>
              ) : null}
              {receipt?.uri ? (
                <View style={{ alignItems: "center", gap: 12 }}>
                  <ReceiptAttachment receipt={receipt} height={230} zoomable={paperPhoto} />
                  <Txt size={15} color={C.muted}>
                    {receipt.name}
                  </Txt>
                  {fileIssue ? (
                    <View
                      accessibilityRole="alert"
                      style={{
                        padding: 12,
                        backgroundColor: "#FFF0F1",
                        borderRadius: 10,
                      }}
                    >
                      <Txt size={16} color="#923C3A">
                        {fileIssue}
                      </Txt>
                    </View>
                  ) : null}
                  <Row style={{ flexWrap: "wrap" }}>
                    <Button
                      variant="secondary"
                      disabled={busy || saveBusy}
                      small
                      icon="image"
                      onPress={() => choose()}
                    >
                      {acceptsPdf ? "다른 파일 선택" : "다른 사진 선택"}
                    </Button>
                    <Button
                      disabled={busy || saveBusy}
                      small
                      icon="spark"
                      variant={paperWorkflow ? "secondary" : "primary"}
                      onPress={() => ocr()}
                    >
                      {busy
                        ? `영수증을 읽는 중 ${progress}%`
                        : isPdfReceipt(receipt)
                          ? "PDF에서 정보 읽기"
                          : paperPhoto
                            ? "제품명·구매일 읽기"
                            : "사진에서 정보 읽기"}
                    </Button>
                  </Row>
                  {paperWorkflow ? (
                    <Button
                      disabled={saveBusy}
                      icon="image"
                      onPress={() => {
                        void archivePhoto().catch((e) => {
                          if (alive.current)
                            setError(
                              e instanceof Error
                                ? e.message
                                : "사진을 보관하지 못했어요.",
                            );
                        });
                      }}
                    >
                      {saveBusy ? "저장 중…" : "사진만 보관"}
                    </Button>
                  ) : null}
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    acceptsPdf ? "영수증 파일 선택" : "사진 선택"
                  }
                  onPress={() => choose()}
                  style={{
                    padding: 36,
                    alignItems: "center",
                    borderWidth: 1.5,
                    borderColor: "#C6D6EF",
                    borderStyle: "dashed",
                    borderRadius: 14,
                    backgroundColor: "#F8FAFF",
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      padding: 16,
                      borderRadius: 16,
                      backgroundColor: C.softBlue,
                    }}
                  >
                    <Icon name="upload" color={C.blue} size={30} />
                  </View>
                  <Txt size={18} weight="600">
                    {acceptsPdf
                      ? "영수증 사진이나 PDF를 선택해 주세요"
                      : "사진을 선택해 주세요"}
                  </Txt>
                  <Txt size={15} color={C.muted}>
                    {acceptsPdf
                      ? "PDF · JPG · PNG · WEBP, 최대 8MB"
                      : "JPG · PNG · WEBP, 최대 8MB"}
                  </Txt>
                </Pressable>
              )}
              <Row style={{ justifyContent: "center" }}>
                <Button
                  small
                  variant="ghost"
                  icon="camera"
                  disabled={busy || saveBusy}
                  onPress={() => choose(true)}
                >
                  사진 선택 / 촬영
                </Button>
              </Row>
              <Txt size={14} color={C.muted}>
                {mode === "label"
                  ? "라벨의 제품 정보는 저장하기 전에 원본과 대조해 주세요."
                  : isPdfReceipt(receipt)
                    ? "PDF에서 읽은 제품명·구매일·금액을 원본과 확인해 주세요."
                    : "종이 영수증 사진은 원본 그대로 보관할 수 있어요. 원할 때 제품명과 구매일만 읽어요."}
              </Txt>
              {receipt && readFailed && !fileIssue && !paperWorkflow ? (
                <Txt size={15} color={C.muted}>
                  첨부를 직접 확인해 전자기기 구매 영수증이 맞으면 아래 버튼으로
                  계속하세요.
                </Txt>
              ) : null}
              <Button
                disabled={busy || saveBusy || Boolean(fileIssue)}
                variant="secondary"
                onPress={keepAttachment}
              >
                {paperWorkflow
                  ? "직접 입력하여 기한 확인"
                  : isPdfReceipt(receipt)
                    ? "PDF를 보관하고 직접 입력"
                    : receipt
                      ? "사진을 보관하고 직접 입력"
                      : "첨부 없이 직접 입력"}
              </Button>
            </>
          ) : mode === "text" ? (
            <>
              <Field
                label="온라인 영수증 내용"
                value={text}
                onChange={(value) => {
                  setField("text", value);
                  setField("sourceKind", "order");
                }}
                multiline
                placeholder={
                  "구매처: 삼성닷컴\n상품명: Galaxy Book4 Pro\n구매일: 2026.09.15\n결제 금액: 1,890,000원"
                }
                hint="메일이나 구매 내역에서 복사한 내용을 붙여넣어 주세요."
              />
              <Button
                icon="receipt"
                onPress={() => applyText(text)}
                disabled={!text.trim()}
              >
                정보 가져오고 확인하기
              </Button>
            </>
          ) : (
            <View
              style={{
                padding: 20,
                backgroundColor: C.bg,
                borderRadius: 12,
                gap: 16,
              }}
            >
              <Txt size={16} color={C.muted}>
                영수증이 없어도 기기를 등록할 수 있어요. 모르는 구매일·금액은
                ‘모름’으로 선택하고, 영수증은 나중에 추가해 주세요.
              </Txt>
              <Button onPress={() => setField("step", 2)} icon="arrow">
                제품 정보 입력하기
              </Button>
            </View>
          )}
        </>
      ) : paperWorkflow && receipt ? (
        <PaperReceiptForm
          receipt={receipt}
          fields={paperFields}
          onFieldsChange={(next) => setField("paperFields", next)}
          onBack={() => {
            setError("");
            setField("step", 1);
          }}
          onSave={archivePhoto}
        />
      ) : (
        <>
          <View style={{ gap: 20 }}>
            <View style={{ gap: 12 }}>
              <Field
                label="내 기기 이름"
                required
                value={name}
                onChange={(value) => setField("name", value)}
                placeholder="예: 작업용 헤드셋"
                hint="기기 목록에서 알아보기 쉬운 이름을 적어 주세요."
              />
              {modelEntry === "closed" ? (
                <Button
                  variant="secondary"
                  style={{ alignSelf: "flex-start" }}
                  onPress={() => setModelEntry("focused")}
                >
                  모델명·모델번호 추가 (선택)
                </Button>
              ) : (
                <Field
                  label="모델명·모델번호"
                  value={model}
                  onChange={(value) => setField("model", value)}
                  placeholder="예: WH-1000XM5"
                  hint="제품 라벨의 모델번호를 적으면 등록 후 모델명·제조사·제품 종류로 가격과 보증을 조회해요. 나중에 추가해도 돼요."
                  inputRef={modelInput}
                  autoFocus={modelEntry === "focused" && !focusModel}
                />
              )}
            </View>
            <Choices
              label="제조사"
              value={brand}
              onChange={(value) => setField("brand", value)}
              options={brands.map((b) => ({
                value: b,
                label: b === "Samsung" ? "삼성전자" : b,
              }))}
            />
            <Choices
              label="제품 종류"
              value={category}
              onChange={(value) => setField("category", value)}
              options={Object.entries(categories).map(([value, label]) => ({
                value: value as Category,
                label,
              }))}
            />
            <Choices
              label="구매일 확인"
              value={purchaseDateUnknown ? "unknown" : "known"}
              onChange={(value) =>
                setField("purchaseDateUnknown", value === "unknown")
              }
              options={[
                { value: "known", label: "구매일 입력" },
                { value: "unknown", label: "구매일 모름" },
              ]}
            />
            <Row style={{ flexWrap: "wrap" }}>
              {!purchaseDateUnknown ? (
                <Field
                  label="구매일"
                  required
                  value={purchaseDate}
                  onChange={(value) => setField("purchaseDate", value)}
                  placeholder="YYYY-MM-DD"
                />
              ) : (
                <Txt size={15} color={C.muted}>
                  구매일을 확인하기 전에는 예상 보증을 계산하지 않아요.
                </Txt>
              )}
              <Field
                label="배송일 (선택)"
                value={deliveryDate}
                onChange={(value) => setField("deliveryDate", value)}
                placeholder="YYYY-MM-DD"
                hint="LG 제품은 배송일 기준으로 계산해요."
              />
            </Row>
            <Choices
              label="구매 금액 확인"
              value={purchasePriceUnknown ? "unknown" : "known"}
              onChange={(value) =>
                setField("purchasePriceUnknown", value === "unknown")
              }
              options={[
                { value: "known", label: "구매 금액 입력" },
                { value: "unknown", label: "구매 금액 모름" },
              ]}
            />
            <Row style={{ flexWrap: "wrap" }}>
              <Field
                label="구매처"
                value={store}
                onChange={(value) => setField("store", value)}
                placeholder="예: Apple Store"
              />
              {!purchasePriceUnknown ? (
                <Field
                  label="구매 금액 (원)"
                  required
                  hint="실제 0원 구매인 경우에만 0을 입력해 주세요. 모르면 ‘구매 금액 모름’을 선택할 수 있어요."
                  value={price}
                  onChange={(value) => setField("price", value)}
                  placeholder="예: 1550000"
                  number
                />
              ) : (
                <Txt size={15} color={C.muted}>
                  구매 금액을 ‘알 수 없음’으로 저장해요. 0원 구매와 구분돼요.
                </Txt>
              )}
            </Row>
            <Row style={{ flexWrap: "wrap" }}>
              <Field
                label="구매 국가"
                value={country}
                onChange={(value) => setField("country", value)}
                placeholder="예: 대한민국, 미국"
              />
              <Field
                label={
                  brand === "Dell" ? "서비스 태그 (선택)" : "일련번호 (선택)"
                }
                value={serial}
                onChange={(value) => setField("serial", value)}
                placeholder="제품 설정 또는 뒷면에서 확인"
              />
            </Row>
            <Choices
              label="구매 상태"
              value={condition}
              onChange={(value) => setField("condition", value)}
              options={[
                { value: "new", label: "새 제품" },
                { value: "used", label: "중고 제품" },
                { value: "refurbished", label: "리퍼 제품" },
              ]}
            />
            {text && !isPaperReceipt(receipt) ? (
              <View
                style={{
                  backgroundColor: C.bg,
                  padding: 14,
                  borderRadius: 11,
                  gap: 5,
                }}
              >
                <Txt size={14} color={C.muted} weight="600">
                  영수증 원문
                </Txt>
                <Txt size={14} color={C.muted} numberOfLines={5}>
                  {text}
                </Txt>
              </View>
            ) : null}
            <View
              style={{
                backgroundColor: C.softBlue,
                padding: 14,
                borderRadius: 11,
              }}
            >
              <Txt size={15} color="#6A82AA">
                보증 기간은 구매 정보와 제조사 정책으로 추정해요. 해외·중고·리퍼
                제품은 ‘확인 필요’로 표시해요.
              </Txt>
              {initial?.warranty.some(
                (w) => w.state === "confirmed" || w.reconfirmationRequired,
              ) ? (
                <Txt size={15} color="#6A82AA">
                  모델명·제조사·제품 종류·구매 조건이 바뀌면 이전 공식 확인
                  날짜와 근거를 보관하고 재확인 필요로 표시해요.
                </Txt>
              ) : null}
            </View>
            <Row style={{ justifyContent: "space-between" }}>
              <Button variant="secondary" onPress={() => setField("step", 1)}>
                영수증 단계로
              </Button>
              <Button icon="check" disabled={saveBusy || busy} onPress={save}>
                {saveBusy
                  ? "저장 중…"
                  : initial
                    ? "수정 내용 저장"
                    : "기기 등록하기"}
              </Button>
            </Row>
          </View>
        </>
      )}
      {step === 2 && parseNote ? (
        <View
          style={{ padding: 14, backgroundColor: C.softBlue, borderRadius: 10 }}
        >
          <Txt size={15} color={C.blue}>
            {parseNote}
          </Txt>
        </View>
      ) : null}
      {error && !(step === 1 && mode === "photo" && error === fileIssue) ? (
        <View
          accessibilityRole="alert"
          style={{ padding: 14, backgroundColor: "#FFF0F1", borderRadius: 10 }}
        >
          <Txt size={15} color="#C04F57">
            {error}
          </Txt>
        </View>
      ) : null}
    </Sheet>
  );
}
export function Detail({
  device: d,
  profileDrafts,
  initialTab = "info",
  onClose,
  onUpdate,
  onDelete,
  onEdit,
  onCompare,
  onPolicy,
  references,
  onComparable,
  onReviewReceipt,
  notify,
}: {
  device: Device;
  profileDrafts: ProfileDrafts;
  initialTab?: "info" | "receipt" | "profile";
  onClose: () => void;
  onUpdate: (d: Device) => Promise<void>;
  onDelete: () => void;
  onEdit: (field?: "model") => void;
  onCompare: () => void;
  onPolicy: (deviceId: string, modelKey: string, policy: CurrentPolicy) => void;
  references: readonly ReferencePrice[];
  onComparable: (value?: ResaleComparable) => Promise<void>;
  onReviewReceipt: (device: Device) => void;
  notify: (s: string) => void;
}) {
  const [tab, setTab] = useState<string>(initialTab);
  const [warrantyItem, setWarrantyItem] = useState("본체");
  const [expiry, setExpiry] = useState(d.warranty[0]?.expiry ?? "");
  const [warrantyStart, setWarrantyStart] = useState(
    d.warranty[0]?.start ?? (d.purchaseDateUnknown ? "" : d.purchaseDate),
  );
  const [state, setState] = useState<"confirmed" | "estimated">("confirmed");
  const [editing, setEditing] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [editingRepairId, setEditingRepairId] = useState<string>();
  const [removeRepairId, setRemoveRepairId] = useState<string>();
  const [date, setDate] = useState(today());
  const [part, setPart] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [repairExpiry, setRepairExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const status = warrantyStatus(d);
  const officialCenter = getProductSupport(d).serviceUrl || support[d.brand].center;
  async function updateExpiry() {
    if (d.purchaseDateUnknown && state === "estimated") {
      notify("구매일을 모르는 기기는 제조사에서 확인한 보증을 입력해 주세요.");
      return;
    }
    if (!isDate(warrantyStart) || !isDate(expiry) || expiry < warrantyStart) {
      notify("보증 시작일과 그 이후의 올바른 만료일을 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      const main = {
        ...(d.warranty.find((w) => w.item === warrantyItem) ?? {
          item: warrantyItem,
          start: d.purchaseDate,
          source: support[d.brand].warranty,
          note: "",
        }),
        expiry,
        start: warrantyStart,
        state,
        reconfirmationRequired: false,
        checkedAt: today(),
        note:
          state === "confirmed"
            ? "사용자가 제조사 공식 안내에서 확인하고 입력한 날짜입니다."
            : "사용자가 직접 입력한 예상 날짜입니다.",
      };
      await onUpdate({
        ...d,
        warranty: d.warranty.some((w) => w.item === warrantyItem)
          ? d.warranty.map((w) => (w.item === warrantyItem ? main : w))
          : [main, ...d.warranty],
      });
      setEditing(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  async function saveRepair() {
    const amount = parseWonInput(cost);
    if (
      !part.trim() ||
      !isDate(date) ||
      date > today() ||
      (!d.purchaseDateUnknown && date < d.purchaseDate) ||
      amount === undefined ||
      (repairExpiry && (!isDate(repairExpiry) || repairExpiry < date))
    ) {
      notify("부품·증상, 수리 날짜와 금액을 확인해 주세요.");
      return;
    }
    setBusy(true);
    try {
      await onUpdate({
        ...d,
        repairs:
          editingRepairId !== undefined
            ? d.repairs.map((r) =>
                r.id === editingRepairId
                  ? {
                      id: r.id,
                      date,
                      part: part.trim(),
                      cost: amount,
                      note: note.trim(),
                      warrantyExpiry: repairExpiry || undefined,
                    }
                  : r,
              )
            : [
                ...d.repairs,
                {
                  id: uid(),
                  date,
                  part: part.trim(),
                  cost: amount,
                  note: note.trim(),
                  warrantyExpiry: repairExpiry || undefined,
                },
              ],
      });
      setRepairing(false);
      setEditingRepairId(undefined);
      setPart("");
      setCost("");
      setNote("");
      setRepairExpiry("");
    } catch (e) {
      notify(e instanceof Error ? e.message : "수리 기록을 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  async function receiptDownload() {
    try {
      if (d.receipt?.uri) await exportReceiptOriginal(d.receipt);
      else if (d.receipt?.text)
        await exportText(`${d.name}-영수증.txt`, d.receipt.text, "text/plain");
    } catch {
      notify("영수증 내보내기에 실패했어요.");
    }
  }
  return (
    <Sheet
      title={d.name}
      subtitle={`${d.brand} · ${categories[d.category]}${d.demo ? " · 시연용 샘플" : ""}`}
      onClose={onClose}
      wide
    >
      <View
        style={{
          flexDirection: "row",
          gap: 20,
          backgroundColor: "#F5F7FA",
          borderRadius: 14,
          padding: 12,
          alignItems: "center",
        }}
      >
        <ProductArt
          category={d.category}
          brand={d.brand}
          width={145}
          height={115}
        />
        <View style={{ flex: 1, gap: 8 }}>
          <Badge
            tone={
              status.key === "active"
                ? "green"
                : status.key === "soon"
                  ? "amber"
                  : "gray"
            }
          >
            {status.label}
          </Badge>
          <Txt size={22} weight="700">
            {status.days === undefined
              ? "보증 확인이 필요해요"
              : status.days < 0
                ? "본체 보증 기간이 지났어요"
                : status.days === 0
                  ? "오늘 예상 보증 만료"
                  : `본체 보증 ${status.days}일 남음`}
          </Txt>
          <Txt size={14} color={C.muted}>
            {displayDate(d.warranty[0]?.expiry)}
            {d.warranty[0]?.state === "estimated" ? " · 예상 만료일" : ""}
            {d.warranty[0]?.reconfirmationRequired ? " · 이전 확인 날짜" : ""}
          </Txt>
        </View>
      </View>
      <Row style={{ flexWrap: "wrap" }}>
        {[
          { v: "info", l: "기기 · 보증 정보" },
          { v: "research", l: "제품 정보 조회" },
          { v: "profile", l: "상태·판매 준비" },
          { v: "summary", l: "요약 내보내기" },
          { v: "receipt", l: "구매 영수증" },
          { v: "history", l: "수리 기록" },
        ].map((t) => (
          <Button
            key={t.v}
            small
            variant={tab === t.v ? "primary" : "secondary"}
            onPress={() => setTab(t.v)}
          >
            {t.l}
          </Button>
        ))}
      </Row>
      {tab === "info" ? (
        <>
          <View style={{ gap: 14 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Txt size={15} color={C.muted}>
                모델명·모델번호
              </Txt>
              {d.model.trim() ? (
                <Txt
                  size={15}
                  weight="500"
                  style={{ flex: 1, textAlign: "right", marginLeft: 15 }}
                >
                  {d.model}
                </Txt>
              ) : (
                <Button
                  small
                  variant="secondary"
                  icon="edit"
                  onPress={() => onEdit("model")}
                >
                  모델명 추가
                </Button>
              )}
            </Row>
            {[
              ["구매일", displayPurchaseDate(d)],
              ...(d.deliveryDate
                ? [["배송일", displayDate(d.deliveryDate)]]
                : []),
              ["구매처", d.store || "미입력"],
              ["구매 금액", displayPurchasePrice(d)],
              [
                "구매 국가 · 상태",
                `${d.country} · ${d.condition === "new" ? "새 제품" : d.condition === "used" ? "중고" : "리퍼"}`,
              ],
              ["일련번호", d.serial || "미입력"],
            ].map(([key, value]) => (
              <Row
                key={key}
                style={{
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                }}
              >
                <Txt size={15} color={C.muted}>
                  {key}
                </Txt>
                <Txt
                  size={15}
                  weight="500"
                  style={{ flex: 1, textAlign: "right", marginLeft: 15 }}
                >
                  {value}
                </Txt>
              </Row>
            ))}
          </View>
          <View style={{ height: 1, backgroundColor: C.line }} />
          <Row style={{ justifyContent: "space-between" }}>
            <Txt size={18} weight="700">
              항목별 보증
            </Txt>
            <Button
              small
              variant="ghost"
              icon="edit"
              onPress={() => setEditing((v) => !v)}
            >
              만료일 수정
            </Button>
          </Row>
          {d.warranty.map((w) => (
            <View
              key={w.item}
              style={{
                padding: 15,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: 12,
                gap: 9,
              }}
            >
              <Row style={{ justifyContent: "space-between" }}>
                <Txt size={16} weight="600">
                  {w.item}
                </Txt>
                <Badge
                  tone={
                    w.state === "confirmed"
                      ? "green"
                      : w.state === "estimated"
                        ? "blue"
                        : "amber"
                  }
                >
                  {w.state === "confirmed"
                    ? "제조사 확인"
                    : w.state === "estimated"
                      ? "예상 날짜"
                      : "확인 필요"}
                </Badge>
              </Row>
              <Txt weight="600">
                {displayDate(w.expiry)}
                {w.reconfirmationRequired ? " · 이전 확인 날짜" : ""}
              </Txt>
              <Txt size={14} color={C.muted}>
                {w.note}
              </Txt>
              {w.source ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() =>
                    Linking.openURL(w.source).catch(() =>
                      notify("공식 안내를 열지 못했어요."),
                    )
                  }
                >
                  <Txt size={14} color={C.blue}>
                    공식 보증 안내 ↗ · 확인일 {displayDate(w.checkedAt)}
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          ))}
          {editing ? (
            <View
              style={{
                backgroundColor: C.bg,
                padding: 16,
                borderRadius: 12,
                gap: 15,
              }}
            >
              <Choices
                label="수정할 보증 항목"
                value={warrantyItem}
                onChange={(value) => {
                  setWarrantyItem(value);
                  setExpiry(
                    d.warranty.find((w) => w.item === value)?.expiry ?? "",
                  );
                  setWarrantyStart(
                    d.warranty.find((w) => w.item === value)?.start ??
                      (d.purchaseDateUnknown ? "" : d.purchaseDate),
                  );
                }}
                options={d.warranty.map((w) => ({
                  value: w.item,
                  label: w.item,
                }))}
              />
              <Field
                label={`${warrantyItem} 보증 시작일`}
                value={warrantyStart}
                onChange={setWarrantyStart}
                placeholder="YYYY-MM-DD"
                hint="공식 안내에서 확인한 시작일을 입력해 주세요. 구매일을 모르는 경우에도 필요해요."
              />
              <Field
                label={`${warrantyItem} 보증 만료일`}
                value={expiry}
                onChange={setExpiry}
                placeholder="YYYY-MM-DD"
              />
              <Choices
                label="날짜 확인 방법"
                value={state}
                onChange={setState}
                options={[
                  { value: "confirmed", label: "제조사에서 직접 확인" },
                  ...(!d.purchaseDateUnknown
                    ? [
                        {
                          value: "estimated" as const,
                          label: "예상 날짜 직접 입력",
                        },
                      ]
                    : []),
                ]}
              />
              <Button disabled={busy} small onPress={updateExpiry}>
                만료일 저장
              </Button>
            </View>
          ) : null}
          <Row style={{ flexWrap: "wrap" }}>
            <Button variant="secondary" small icon="edit" onPress={() => onEdit()}>
              기기 정보 수정
            </Button>
            {officialCenter ? (
              <Button
                small
                icon="external"
                onPress={() =>
                  Linking.openURL(officialCenter).catch(() =>
                    notify("센터 찾기를 열지 못했어요."),
                  )
                }
              >
                공식 AS 센터
              </Button>
            ) : null}
            <Button
              variant="secondary"
              small
              icon="compare"
              onPress={onCompare}
            >
              수리·교체 비교
            </Button>
          </Row>
        </>
      ) : tab === "research" ? (
        <ProductResearchPanel device={d} onModel={() => onEdit("model")} onPolicy={onPolicy} notify={notify}
          references={references} onComparable={onComparable} onEditCondition={() => setTab("profile")} />
      ) : tab === "summary" ? (
        <DeviceSummaryExport device={d} notify={notify} />
      ) : tab === "profile" ? (
        <DeviceProfilePanel
          key={d.id}
          device={d}
          drafts={profileDrafts}
          onResale={() => setTab("research")}
          onUpdate={onUpdate}
          notify={notify}
        />
      ) : tab === "receipt" ? (
        <>
          {d.receipt ? (
            <View style={{ gap: 16 }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Txt weight="600">{d.receipt.name}</Txt>
                <Button
                  small
                  variant="secondary"
                  icon="download"
                  onPress={receiptDownload}
                >
                  원본 내보내기
                </Button>
              </Row>
              <ReceiptAttachment receipt={d.receipt} height={360} zoomable={isPaperReceipt(d.receipt)} />
              {isPaperReceipt(d.receipt) && d.receipt.paperDetails ? (
                <PaperReceiptSummary details={d.receipt.paperDetails} />
              ) : null}
              {d.receipt.text && !isPaperReceipt(d.receipt) ? (
                <View
                  style={{
                    padding: 20,
                    backgroundColor: C.bg,
                    borderRadius: 12,
                  }}
                >
                  <Txt size={15} style={{ lineHeight: 23 }}>
                    {d.receipt.text}
                  </Txt>
                </View>
              ) : null}
            </View>
          ) : (
            <Empty
              title="영수증을 추가해 주세요"
              body="AS에 필요한 구매 증빙을 함께 보관해요."
            />
          )}
          <ReceiptEditor
            device={d}
            onUpdate={onUpdate}
            onReview={onReviewReceipt}
            notify={notify}
          />
        </>
      ) : (
        <>
          <Row style={{ justifyContent: "space-between" }}>
            <Txt size={17} weight="700">
              수리 기록 {d.repairs.length}건
            </Txt>
            <Button
              small
              variant="secondary"
              icon="plus"
              onPress={() => {
                setEditingRepairId(undefined);
                setDate(today());
                setPart("");
                setCost("");
                setNote("");
                setRepairExpiry("");
                setRepairing(true);
              }}
            >
              수리 기록 추가
            </Button>
          </Row>
          {repairing ? (
            <View
              style={{
                gap: 16,
                padding: 18,
                borderRadius: 12,
                backgroundColor: C.bg,
              }}
            >
              <Row style={{ flexWrap: "wrap" }}>
                <Field
                  label="수리 날짜"
                  value={date}
                  onChange={setDate}
                  placeholder="YYYY-MM-DD"
                />
                <Field
                  label="수리 비용 (원)"
                  value={cost}
                  onChange={setCost}
                  number
                  placeholder="무상 수리는 0"
                />
              </Row>
              <Field
                label="교체 부품 · 증상"
                value={part}
                onChange={setPart}
                placeholder="예: 배터리 교체"
              />
              <Field
                label="수리 후 보증 만료일 (선택)"
                value={repairExpiry}
                onChange={setRepairExpiry}
                placeholder="YYYY-MM-DD"
                hint="수리 영수증 또는 센터에서 확인한 날짜를 입력해 주세요."
              />
              <Field
                label="메모"
                value={note}
                onChange={setNote}
                placeholder="센터명, 수리 내용"
              />
              <Button disabled={busy} small onPress={saveRepair}>
                {editingRepairId ? "수리 기록 수정 저장" : "수리 기록 저장"}
              </Button>
              <Button
                small
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  setRepairing(false);
                  setEditingRepairId(undefined);
                }}
              >
                입력 취소
              </Button>
            </View>
          ) : null}
          {d.repairs.length ? (
            [...d.repairs]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((r) => (
                <View
                  key={r.id}
                  style={{
                    padding: 18,
                    borderWidth: 1,
                    borderColor: C.line,
                    borderRadius: 12,
                    gap: 8,
                  }}
                >
                  <Row style={{ justifyContent: "space-between" }}>
                    <Txt weight="600">{r.part}</Txt>
                    <Txt size={16} weight="600">
                      {r.cost === 0 ? "무상" : `${money(r.cost)}원`}
                    </Txt>
                  </Row>
                  <Txt size={15} color={C.muted}>
                    {displayDate(r.date)} · {r.note || "메모 없음"}
                  </Txt>
                  {r.warrantyExpiry ? (
                    <Badge tone="green">
                      수리 후 보증 {displayDate(r.warrantyExpiry)}까지 · 직접
                      입력
                    </Badge>
                  ) : null}
                  <Row style={{ flexWrap: "wrap" }}>
                    <Button
                      small
                      variant="secondary"
                      onPress={() => {
                        setEditingRepairId(r.id);
                        setDate(r.date);
                        setPart(r.part);
                        setCost(String(r.cost));
                        setNote(r.note);
                        setRepairExpiry(r.warrantyExpiry ?? "");
                        setRepairing(true);
                      }}
                    >
                      수리 기록 수정
                    </Button>
                    <Button
                      small
                      variant="ghost"
                      icon="trash"
                      onPress={() => setRemoveRepairId(r.id)}
                    >
                      이 기록 삭제
                    </Button>
                  </Row>
                  {removeRepairId === r.id ? (
                    <View
                      style={{
                        gap: 9,
                        padding: 12,
                        backgroundColor: "#FFF3F3",
                        borderRadius: 10,
                      }}
                    >
                      <Txt size={15}>이 수리 기록을 삭제할까요?</Txt>
                      <Row>
                        <Button
                          small
                          variant="secondary"
                          disabled={busy}
                          onPress={() => setRemoveRepairId(undefined)}
                        >
                          취소
                        </Button>
                        <Button
                          small
                          variant="danger"
                          disabled={busy}
                          onPress={async () => {
                            setBusy(true);
                            try {
                              await onUpdate({
                                ...d,
                                repairs: d.repairs.filter((x) => x.id !== r.id),
                              });
                              setRemoveRepairId(undefined);
                              if (editingRepairId === r.id) {
                                setRepairing(false);
                                setEditingRepairId(undefined);
                              }
                            } catch (e) {
                              notify(
                                e instanceof Error
                                  ? e.message
                                  : "수리 기록을 삭제하지 못했어요.",
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          수리 기록 삭제 확인
                        </Button>
                      </Row>
                    </View>
                  ) : null}
                </View>
              ))
          ) : !repairing ? (
            <Empty
              title="아직 수리 기록이 없어요"
              body="수리한 부품과 비용을 기록해 두면 다음에 도움이 돼요."
            />
          ) : null}
        </>
      )}
      <View style={{ height: 1, backgroundColor: C.line }} />
      <Row style={{ justifyContent: "space-between" }}>
        <Txt size={14} color={C.muted}>
          등록만으로 무상 수리를 확정하지 않아요.
        </Txt>
        <Button variant="danger" small icon="trash" onPress={onDelete}>
          기기 삭제
        </Button>
      </Row>
    </Sheet>
  );
}
export function Confirm({
  title,
  body,
  onCancel,
  onConfirm,
  danger = false,
  busy = false,
}: {
  title: string;
  body: string;
  onCancel: () => void;
  onConfirm: () => void;
  danger?: boolean;
  busy?: boolean;
}) {
  return (
    <Sheet title={title} onClose={onCancel}>
      <Txt size={16} color={C.muted}>
        {body}
      </Txt>
      <Row style={{ justifyContent: "flex-end" }}>
        <Button variant="secondary" onPress={onCancel} disabled={busy}>
          취소
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          onPress={onConfirm}
          disabled={busy}
        >
          {busy ? "처리 중…" : "확인"}
        </Button>
      </Row>
    </Sheet>
  );
}
