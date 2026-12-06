import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { ArchivedReceiptPhoto } from "./domain";
import { exportReceiptOriginal } from "./files";
import { Sheet } from "./modals";
import { recognizeReceipt } from "./ocr";
import {
  inspectPaperReceipt,
  mergePaperReceiptDetails,
  type PaperReceiptDetails,
} from "./paper-receipt";
import { PaperReceiptForm, PaperReceiptSummary, paperWarrantyLabel } from "./PaperReceiptForm";
import { ReceiptAttachment } from "./ReceiptAttachment";
import { Button, C, Card, Icon, Row, Txt } from "./ui";

type ArchiveActions = {
  onUpdate: (photo: ArchivedReceiptPhoto) => Promise<void>;
  onRemove: (photo: ArchivedReceiptPhoto) => Promise<void>;
};

export function ReceiptPhotoArchive({
  photos,
  onUpdate,
  onRemove,
}: ArchiveActions & { photos: ArchivedReceiptPhoto[] }) {
  const [selectedId, setSelectedId] = useState<string>();
  const selected = photos.find((photo) => photo.id === selectedId);
  if (!photos.length) return null;
  return (
    <View style={{ gap: 12 }}>
      <Txt accessibilityRole="header" size={20} weight="700">
        보관한 영수증 사진 {photos.length}장
      </Txt>
      {photos.map((photo) => {
        const warranty = paperWarrantyLabel(photo);
        return (
          <Pressable
            key={photo.id}
            accessibilityRole="button"
            accessibilityLabel={`${photo.productName || photo.name} 사진 보기`}
            onPress={() => setSelectedId(photo.id)}
          >
            <Card style={{ padding: 16 }}>
              <Row>
                <Icon name="image" color={C.blue} size={23} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt weight="700">{photo.productName || photo.name}</Txt>
                  <Txt size={15} color={C.muted}>
                    {photo.purchaseDate
                      ? `구매일 ${photo.purchaseDate}`
                      : `보관일 ${photo.createdAt}`}
                    {warranty ? ` · ${warranty}` : ""}
                  </Txt>
                </View>
                <Icon name="right" size={16} />
              </Row>
            </Card>
          </Pressable>
        );
      })}
      {selected && (
        <PhotoDetail
          key={selected.id}
          photo={selected}
          onUpdate={onUpdate}
          onRemove={onRemove}
          onClose={() => setSelectedId(undefined)}
        />
      )}
    </View>
  );
}

function PhotoDetail({
  photo,
  onUpdate,
  onRemove,
  onClose,
}: ArchiveActions & {
  photo: ArchivedReceiptPhoto;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<PaperReceiptDetails>();
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  async function read() {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setReading(true);
    setMessage("");
    try {
      const text = await recognizeReceipt(photo.uri, () => {}, {
        signal: request.signal, paperPhoto: true,
      });
      if (request.signal.aborted) return;
      const { details: found, issue } = inspectPaperReceipt(text ?? "");
      if (issue) {
        setMessage(issue);
        return;
      }
      setDraft(mergePaperReceiptDetails(photo, found));
      if (!found.productName && !found.purchaseDate)
        setMessage(
          "구매일과 제품명을 찾지 못했어요. 사진을 보며 직접 입력할 수 있어요.",
        );
    } catch {
      if (!request.signal.aborted) {
        setDraft(photo);
        setMessage("사진에서 정보를 읽지 못했어요. 직접 입력할 수 있어요.");
      }
    } finally {
      if (!request.signal.aborted) setReading(false);
    }
  }
  async function save(details: PaperReceiptDetails) {
    setBusy(true);
    try {
      await onUpdate({
        ...photo,
        productName: details.productName,
        purchaseDate: details.purchaseDate,
        warrantyMonths: details.warrantyMonths,
      });
      setDraft(undefined);
      setMessage("");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await onRemove(photo);
      onClose();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "영수증 사진을 삭제하지 못했어요.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      title="보관한 영수증 사진"
      subtitle={photo.name}
      onClose={() => !busy && onClose()}
    >
      {message ? (
        <Txt size={16} accessibilityLiveRegion="polite">
          {message}
        </Txt>
      ) : null}
      {draft ? (
        <PaperReceiptForm
          receipt={photo}
          initialDetails={draft}
          onSave={save}
          onBack={() => {
            setDraft(undefined);
            setMessage("");
          }}
        />
      ) : (
        <>
          <ReceiptAttachment receipt={photo} height={265} zoomable />
          <PaperReceiptSummary details={photo} />
          <Row style={{ flexWrap: "wrap" }}>
            <Button
              small
              disabled={busy || reading}
              icon="edit"
              onPress={() => {
                setMessage("");
                setDraft(photo);
              }}
            >
              사진 정보 수정
            </Button>
            <Button
              small
              disabled={busy || reading}
              icon="spark"
              variant="secondary"
              onPress={read}
            >
              {reading ? "읽는 중…" : "구매일·제품명 읽기"}
            </Button>
            <Button
              small
              disabled={busy}
              icon="download"
              variant="secondary"
              onPress={async () => {
                try {
                  await exportReceiptOriginal(photo);
                } catch {
                  setMessage("원본을 내보내지 못했어요. 다시 시도해 주세요.");
                }
              }}
            >
              원본 내보내기
            </Button>
          </Row>
          {confirmDelete ? (
            <View style={{ gap: 8 }}>
              <Txt>이 사진과 입력한 정보를 보관함에서 삭제할까요?</Txt>
              <Row>
                <Button
                  small
                  disabled={busy}
                  variant="secondary"
                  onPress={() => setConfirmDelete(false)}
                >
                  취소
                </Button>
                <Button small disabled={busy} variant="danger" onPress={remove}>
                  삭제 확인
                </Button>
              </Row>
            </View>
          ) : (
            <Button
              small
              disabled={busy || reading}
              variant="ghost"
              onPress={() => setConfirmDelete(true)}
            >
              사진 삭제
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}
