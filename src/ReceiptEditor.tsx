import React, { useState, useEffect, useMemo, useRef } from "react";
import { View, Platform } from "react-native";
import { isPdfReceipt, ReceiptAttachment } from "./ReceiptAttachment";
import { PaperReceiptForm } from "./PaperReceiptForm";
import { Button, Field, Txt, Row, C } from "./ui";
import { today, type Device, type Receipt } from "./domain";
import { pickReceipt, deleteReceipt } from "./files";
import { recognizeReceipt } from "./ocr";
import { nonDeviceReceiptReason } from "./receipt-eligibility";
import {
  inspectPaperReceipt,
  isPaperReceipt,
  mergePaperReceiptDetails,
  type PaperReceiptDetails,
} from "./paper-receipt";

type FileInspection = { reason?: string; unreadable?: string };

export function ReceiptEditor({
  device,
  onUpdate,
  onReview,
  notify,
}: {
  device: Device;
  onUpdate: (d: Device) => Promise<void>;
  onReview: (d: Device) => void;
  notify: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState<Receipt | undefined>(device.receipt),
    [text, setText] = useState(device.receipt?.text ?? ""),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [progress, setProgress] = useState(0),
    [removing, setRemoving] = useState(false),
    [inspection, setInspection] = useState<FileInspection>();
  const [paperForm, setPaperForm] = useState<PaperReceiptDetails>();
  const paper = isPaperReceipt(draft);
  const textWarning = useMemo(
    () => (paper ? undefined : nonDeviceReceiptReason(text)),
    [paper, text],
  );
  const savedFileWarning = useMemo(
    () =>
      !paper && draft?.uri && draft.text && draft.kind !== "label"
        ? nonDeviceReceiptReason(draft.text)
        : undefined,
    [draft, paper],
  );
  const warning = inspection?.reason || savedFileWarning || textWarning;
  const alive = useRef(true);
  const ocrAbort = useRef<AbortController | undefined>(undefined);
  const picked = useRef<Receipt | undefined>(undefined);
  const pickerVersion = useRef(0);
  function discardPicked() {
    const unused = picked.current;
    picked.current = undefined;
    if (unused) void deleteReceipt(unused).catch(() => {});
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ocrAbort.current?.abort();
      discardPicked();
    };
  }, []);
  function edit(next: Receipt | undefined) {
    ++pickerVersion.current;
    ocrAbort.current?.abort();
    discardPicked();
    setDraft(next);
    setPaperForm(undefined);
    setInspection(undefined);
    setText(next?.text ?? "");
    setEditing(true);
  }
  async function choose() {
    const version = ++pickerVersion.current;
    try {
      const selected = await pickReceipt();
      if (!selected) return;
      if (!alive.current || version !== pickerVersion.current) {
        await deleteReceipt(selected);
        return;
      }
      edit(selected);
      picked.current = selected;
    } catch (e) {
      if (alive.current && version === pickerVersion.current)
        notify(e instanceof Error ? e.message : "파일을 선택하지 못했어요.");
    }
  }
  async function read(preserveText = false) {
    if (!draft?.uri) return;
    ocrAbort.current?.abort();
    const controller = new AbortController();
    ocrAbort.current = controller;
    setBusy(true);
    setProgress(0);
    if (paper) setInspection(undefined);
    try {
      const value = await recognizeReceipt(
        draft.uri,
        (p) => alive.current && !controller.signal.aborted && setProgress(p),
        { signal: controller.signal, paperPhoto: paper },
      );
      if (!alive.current || controller.signal.aborted) return;
      if (!value?.trim()) {
        setInspection((previous) =>
          previous?.reason
            ? previous
            : { unreadable: "첨부에서 상품명을 읽을 수 없어요." },
        );
        return;
      }
      if (paper) {
        const { details, issue } = inspectPaperReceipt(value);
        if (issue || (!details.productName && !details.purchaseDate)) {
          setInspection({
            unreadable: issue ?? "제품명과 구매일을 찾지 못했어요.",
          });
          return;
        }
        setPaperForm(mergePaperReceiptDetails(draft.paperDetails, details));
        return;
      }
      const reason = nonDeviceReceiptReason(value);
      setInspection((previous) => (previous?.reason ? previous : { reason }));
      if (!preserveText || !text.trim()) setText(value);
      return reason ? undefined : value;
    } catch (e) {
      if (alive.current && !controller.signal.aborted)
        setInspection((previous) =>
          previous?.reason
            ? previous
            : {
                unreadable:
                  e instanceof Error ? e.message : "첨부 파일을 읽지 못했어요.",
              },
        );
    } finally {
      if (ocrAbort.current === controller) {
        ocrAbort.current = undefined;
        if (alive.current) setBusy(false);
      }
    }
  }
  async function submit(
    action: "save" | "review",
    details?: PaperReceiptDetails,
  ) {
    if (
      saving ||
      (paper && action === "review") ||
      (!paper && (busy || warning || inspection?.unreadable))
    )
      return;
    ++pickerVersion.current;
    if (paper) ocrAbort.current?.abort();
    if (!draft && !text.trim()) {
      notify("파일을 선택하거나 영수증 내용을 입력해 주세요.");
      return;
    }
    let source = text.trim();
    // Inspect a new electronic receipt before saving a manual description.
    if (!paper && draft?.uri && draft !== device.receipt && !inspection) {
      const recognized = await read(true);
      if (!recognized) return;
      if (!source) source = recognized.trim();
    }
    const receipt: Receipt = {
      ...draft,
      name: draft?.name ?? "온라인 영수증.txt",
      createdAt: draft?.createdAt ?? today(),
      text: paper ? draft?.text : source || undefined,
      ...(paper && details ? { paperDetails: details } : {}),
    };
    if (action === "review") {
      picked.current = undefined;
      onReview({ ...device, receipt });
      return;
    }
    const pendingFile = picked.current;
    picked.current = undefined;
    setSaving(true);
    try {
      await onUpdate({ ...device, receipt });
      if (alive.current) {
        setEditing(false);
        setPaperForm(undefined);
        notify(paper ? "영수증 사진을 보관했어요." : "영수증을 저장했어요.");
      }
    } catch (e) {
      if (alive.current) {
        picked.current = pendingFile;
        notify(e instanceof Error ? e.message : "영수증을 저장하지 못했어요.");
      } else if (pendingFile) await deleteReceipt(pendingFile);
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  if (editing && paper && draft && paperForm) {
    return (
      <PaperReceiptForm
        receipt={draft}
        initialDetails={paperForm}
        onSave={(details) => submit("save", details)}
        onBack={() => setPaperForm(undefined)}
      />
    );
  }
  return (
    <View style={{ gap: 15 }}>
      <Row style={{ flexWrap: "wrap" }}>
        <Button
          small
          variant="secondary"
          icon="edit"
          disabled={busy || saving}
          onPress={() => edit(device.receipt)}
        >
          영수증 내용 수정
        </Button>
        <Button
          small
          variant="secondary"
          icon="image"
          disabled={busy || saving}
          onPress={choose}
        >
          {Platform.OS === "web"
            ? "영수증 파일 선택 / 교체"
            : "사진 선택 / 교체"}
        </Button>
        {device.receipt ? (
          <Button
            small
            variant="danger"
            disabled={busy || saving}
            onPress={() => setRemoving(true)}
          >
            영수증 삭제
          </Button>
        ) : null}
      </Row>
      {editing ? (
        <View
          style={{
            padding: 16,
            backgroundColor: C.bg,
            borderRadius: 12,
            gap: 15,
          }}
        >
          {draft?.uri ? (
            <>
              <ReceiptAttachment receipt={draft} height={180} zoomable={paper} />
              <Txt size={14} color={C.muted}>
                선택한 파일 · {draft.name}
              </Txt>
              {paper ? (
                <Txt size={16} color={C.muted}>
                  증빙용 원본 사진을 보관해요. 보증기한을 확인하려면 영수증의
                  제품명과 구매일을 읽거나 직접 입력해 주세요.
                </Txt>
              ) : null}
              <Button
                small
                variant="secondary"
                icon="spark"
                disabled={busy || saving}
                onPress={() => read()}
              >
                {busy
                  ? `인식 중 ${progress}%`
                  : paper
                    ? "제품명·구매일 읽기"
                    : isPdfReceipt(draft)
                      ? "PDF 다시 읽기"
                      : "사진 다시 읽기"}
              </Button>
              {paper ? (
                <Button
                  small
                  variant="secondary"
                  disabled={saving}
                  onPress={() => {
                    ocrAbort.current?.abort();
                    setInspection(undefined);
                    setPaperForm(draft.paperDetails ?? {});
                  }}
                >
                  사진 정보 수정
                </Button>
              ) : null}
            </>
          ) : null}
          {!paper ? (
            <Field
              label="영수증 원문 수정"
              value={text}
              onChange={(value) => {
                ocrAbort.current?.abort();
                setText(value);
              }}
              multiline
              hint="OCR 결과의 날짜·금액·제품명을 확인해 주세요. 영수증만 저장하면 기기 정보는 유지됩니다."
            />
          ) : null}
          {warning ? (
            <Txt size={16} color="#983832" accessibilityRole="alert">
              {warning}{" "}
              {device.receipt ? "현재 저장된 영수증은 그대로 보관돼요." : ""}
            </Txt>
          ) : inspection?.unreadable ? (
            <View style={{ gap: 8 }}>
              <Txt size={16} color={C.ink} accessibilityRole="alert">
                {inspection.unreadable}{" "}
                {paper
                  ? "원본 사진을 보관하거나 사진 정보를 직접 입력할 수 있어요."
                  : "원본의 상품을 직접 확인하거나 다른 파일을 선택해 주세요."}
              </Txt>
              {!paper ? (
                <Button
                  small
                  variant="secondary"
                  disabled={busy || saving}
                  onPress={() => setInspection({})}
                >
                  전자기기 구매 영수증임을 직접 확인했어요
                </Button>
              ) : null}
            </View>
          ) : null}
          <Row style={{ flexWrap: "wrap" }}>
            <Button
              small
              disabled={
                saving ||
                (!paper && (busy || !!warning || !!inspection?.unreadable))
              }
              onPress={() => submit("save")}
            >
              {paper ? "사진만 보관" : "영수증 저장"}
            </Button>
            {!paper ? (
              <Button
                small
                variant="secondary"
                disabled={
                  busy ||
                  saving ||
                  !text.trim() ||
                  !!warning ||
                  !!inspection?.unreadable
                }
                onPress={() => submit("review")}
              >
                입력값으로 기기 정보 검토
              </Button>
            ) : null}
            <Button
              small
              variant="ghost"
              disabled={saving || (!paper && busy)}
              onPress={() => {
                ++pickerVersion.current;
                ocrAbort.current?.abort();
                discardPicked();
                setDraft(device.receipt);
                setText(device.receipt?.text ?? "");
                setEditing(false);
              }}
            >
              수정 취소
            </Button>
          </Row>
        </View>
      ) : null}
      {removing ? (
        <View
          style={{
            backgroundColor: "#FFF2F2",
            padding: 15,
            borderRadius: 12,
            gap: 12,
          }}
        >
          <Txt size={15}>
            영수증 첨부 파일과 원문을 삭제할까요? 기기와 보증·수리 기록은
            유지돼요.
          </Txt>
          <Row>
            <Button
              small
              variant="secondary"
              disabled={busy || saving}
              onPress={() => setRemoving(false)}
            >
              취소
            </Button>
            <Button
              small
              variant="danger"
              disabled={busy || saving}
              onPress={async () => {
                setBusy(true);
                try {
                  await onUpdate({ ...device, receipt: undefined });
                  discardPicked();
                  setDraft(undefined);
                  setText("");
                  setEditing(false);
                  setRemoving(false);
                } catch (e) {
                  notify(
                    e instanceof Error
                      ? e.message
                      : "영수증을 삭제하지 못했어요.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              영수증 삭제 확인
            </Button>
          </Row>
        </View>
      ) : null}
    </View>
  );
}
