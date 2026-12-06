import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator } from "react-native";
import { uid, type Device, type Receipt } from "./domain";
import { Register, Sheet } from "./modals";
import { Button, C, Row, Txt } from "./ui";
import type { PaperReceiptDetails } from "./paper-receipt";
import {
  RegistrationDraftConflictError,
  type RegistrationDraft,
  type StoredRegistrationDraft,
} from "./registration-draft";
import {
  clearAllRegistrationDrafts,
  clearRegistrationDraft,
  loadRegistrationDraft,
  saveRegistrationDraft,
} from "./registration-draft-store";

// Keep the last unsaved change available when a browser storage write fails.
// The app owns this object across modal closes, including browser Back.
export class RegistrationDraftRecovery {
  unsaved: StoredRegistrationDraft | null = null;
  private pending: Promise<unknown> = Promise.resolve();

  run<T>(work: () => Promise<T>): Promise<T> {
    const job = this.pending.then(work);
    this.pending = job.catch(() => {});
    return job;
  }

  clearAll() {
    return this.run(async () => {
      const files = await clearAllRegistrationDrafts();
      if (this.unsaved?.draft.receipt) files.push(this.unsaved.draft.receipt);
      this.unsaved = null;
      return files;
    });
  }
}

type Gate =
  | { state: "loading" }
  | { state: "offer"; record: StoredRegistrationDraft }
  | { state: "form"; initial?: RegistrationDraft };

export function NewDeviceRegistration({
  recovery,
  onClose,
  onSave,
  onArchivePhoto,
  notify,
  releaseFile,
  isRegistered,
}: {
  recovery: RegistrationDraftRecovery;
  onClose: () => void;
  onSave: (device: Device) => Promise<void>;
  onArchivePhoto: (
    receipt: Receipt,
    details: PaperReceiptDetails | undefined,
    id: string,
  ) => Promise<void>;
  notify: (message: string) => void;
  releaseFile: (receipt?: Receipt) => void;
  isRegistered: (id: string) => boolean;
}) {
  const [gate, setGate] = useState<Gate>({ state: "loading" });
  const [error, setError] = useState("");
  const id = useRef("");
  const completing = useRef(false);
  const editedDuringSave = useRef<RegistrationDraft | null | undefined>(
    undefined,
  );
  const switching = useRef(false);
  const warned = useRef(false);
  const [discarding, setDiscarding] = useState(false);

  useEffect(() => {
    let current = true;
    recovery
      .run(async () => {
        let record = recovery.unsaved ?? (await loadRegistrationDraft());
        // A completed registration owns this id even if the subsequent draft
        // deletion was interrupted by a browser close.
        while (record && isRegistered(record.id)) {
          releaseFile(await clearRegistrationDraft(record.id));
          recovery.unsaved = null;
          record = await loadRegistrationDraft();
        }
        if (current) {
          id.current = record?.id ?? uid();
          setGate(record ? { state: "offer", record } : { state: "form" });
        }
      })
      .catch(() => {
        if (current) {
          id.current = uid();
          setGate({ state: "form" });
          notify("임시 입력을 읽지 못했어요. 이 창에서 새로 작성할 수 있어요.");
        }
      });
    return () => {
      current = false;
    };
  }, [recovery]);

  function changed(draft: RegistrationDraft | null) {
    if (completing.current) {
      editedDuringSave.current = draft;
      return;
    }
    void recovery
      .run(async () => {
        if (!draft) {
          // Clearing the form retires the previous id. Future input starts a
          // new draft so a delayed write cannot bring the old receipt back.
          const previous = id.current;
          id.current = uid();
          recovery.unsaved = null;
          releaseFile(await clearRegistrationDraft(previous));
          return;
        }
        try {
          releaseFile(await saveRegistrationDraft({ id: id.current, draft }));
        } catch (e) {
          if (!(e instanceof RegistrationDraftConflictError)) throw e;
          // Preserve independently changed input from this tab under its own id.
          id.current = uid();
          await saveRegistrationDraft({ id: id.current, draft });
        }
        recovery.unsaved = null;
        warned.current = false;
      })
      .catch(() => {
        recovery.unsaved = draft ? { id: id.current, draft } : null;
        if (!warned.current) {
          warned.current = true;
          notify(
            "브라우저 저장소에 임시 입력을 저장하지 못했어요. 이 탭을 열어 두면 다시 불러올 수 있어요.",
          );
        }
      });
  }

  async function startOver(record: StoredRegistrationDraft) {
    if (switching.current) return;
    switching.current = true;
    setDiscarding(true);
    setError("");
    try {
      await recovery.run(async () => {
        try {
          releaseFile(await clearRegistrationDraft(record.id));
        } catch (e) {
          // Starting over here must not discard a newer edit in another tab.
          if (!(e instanceof RegistrationDraftConflictError)) throw e;
        }
        releaseFile(recovery.unsaved?.draft.receipt);
        recovery.unsaved = null;
      });
      id.current = uid();
      setGate({ state: "form" });
    } catch {
      setError("임시 입력을 지우지 못했어요. 다시 시도해 주세요.");
    } finally {
      switching.current = false;
      setDiscarding(false);
    }
  }

  async function finish(save: (id: string) => Promise<void>) {
    if (completing.current)
      throw new Error("등록 내용을 저장하고 있어요. 잠시만 기다려 주세요.");
    completing.current = true;
    try {
      await recovery.run(async () => {
        await save(id.current);
        recovery.unsaved = null;
        try {
          releaseFile(await clearRegistrationDraft(id.current));
        } catch {
          // A committed device or archived photo is authoritative on reopen.
        }
      });
    } catch (e) {
      completing.current = false;
      if (editedDuringSave.current !== undefined) {
        changed(editedDuringSave.current);
        editedDuringSave.current = undefined;
      }
      throw e;
    }
  }

  if (gate.state === "form")
    return (
      <Register
        draft={gate.initial}
        onDraftChange={changed}
        onClose={onClose}
        notify={notify}
        onSave={(device) => finish((id) => onSave({ ...device, id }))}
        onArchivePhoto={(receipt, details) =>
          finish((id) => onArchivePhoto(receipt, details, id))
        }
      />
    );
  return (
    <Sheet title="새 기기 등록" onClose={onClose}>
      {gate.state === "loading" ? (
        <ActivityIndicator color={C.blue} />
      ) : (
        <>
          <Txt weight="700" size={19}>
            입력중이던 정보가 있습니다. 불러오시겠습니까?
          </Txt>
          <Txt size={16} color={C.muted}>
            불러오면 작성하던 단계에서 이어집니다. 새로 작성을 선택하면 이전
            임시 입력이 삭제됩니다.
          </Txt>
          {error ? (
            <Txt accessibilityRole="alert" color="#983832">
              {error}
            </Txt>
          ) : null}
          <Row style={{ flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Button
              disabled={discarding}
              variant="secondary"
              onPress={() => startOver(gate.record)}
            >
              새로 작성
            </Button>
            <Button
              disabled={discarding}
              onPress={() =>
                setGate({ state: "form", initial: gate.record.draft })
              }
            >
              불러오기
            </Button>
          </Row>
        </>
      )}
    </Sheet>
  );
}
