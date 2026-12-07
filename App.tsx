import { BackupRestore } from "./src/BackupRestore";
import { NewDeviceRegistration, RegistrationDraftRecovery } from "./src/NewDeviceRegistration";
import { BackupDownloads } from "./src/BackupDownloads";
import type { BackupFile } from "./src/backup-volumes";
import { isPaperReceipt, type PaperReceiptDetails } from "./src/paper-receipt";
import { coverageItems, normalizeLeadDays, validateBackup } from "./src/domain";
import { refreshedWarranty, refreshResearch, researchItem, researchKey, type CurrentPolicy } from "./src/product-research";
import type { ResaleComparable } from "./src/profile";
import { ProfileDrafts } from "./src/profile-drafts";
import React, { useState, useEffect, useRef } from "react";
import {
  View,
  ScrollView,
  Pressable,
  TextInput,
  Platform,
  useWindowDimensions,
  ActivityIndicator,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { C, Txt, Icon, Button, Logo, Row, font } from "./src/ui";
import {
  today,
  makeDemo,
  defaultSettings,
  warrantyStatus,
  daysUntil,
  type AppData,
  type Device,
  type Receipt,
  type ArchivedReceiptPhoto,
  uid,
} from "./src/domain";
import { loadData, saveData } from "./src/storage";
import {
  InvalidStoredRecordError,
  StorageConflictError,
} from "./src/storage-errors";
import {
  exportBackup,
  importBackup,
  exportCalendar,
  exportText,
  deleteReceipt,
} from "./src/files";
import { syncNotifications } from "./src/notifications";
import {
  navigation,
  Dashboard,
  Devices,
  Warranties,
  Receipts,
  Comparison,
  Support,
  SettingsScreen,
  type Page,
  type ScreenProps,
} from "./src/screens";
import { Register, Detail, Confirm, Sheet } from "./src/modals";
type Confirmation = {
  title: string;
  body: string;
  danger?: boolean;
  action: () => Promise<void>;
};
type Panel =
  | { kind: "detail"; id: string; tab: "info" | "receipt" | "profile" }
  | { kind: "register"; id?: string; focusModel?: boolean };
type AppLocation = { page: Page; panel?: Panel; compareDeviceId?: string };
const home: AppLocation = { page: "home" };

export default function App() {
  const { width } = useWindowDimensions();
  const desktop = width >= 960;
  const [data, setData] = useState<AppData>();
  const dataRef = useRef<AppData | undefined>(undefined);
  const [registrationRecovery] = useState(() => new RegistrationDraftRecovery());
  const [profileDrafts] = useState(() => new ProfileDrafts());
  const [loadError, setLoadError] = useState("");
  const [unreadableRecord, setUnreadableRecord] =
    useState<InvalidStoredRecordError>();
  const [recoveryStatus, setRecoveryStatus] = useState("");
  const [location, setLocation] = useState<AppLocation>(home);
  const [registeredId, setRegisteredId] = useState<string>();
  const [reviewDraft, setReviewDraft] = useState<Receipt>();
  useEffect(() => () => { releaseUnusedFile(reviewDraft); }, [reviewDraft]);
  const { page, panel } = location;
  const detailId = panel?.kind === "detail" ? panel.id : undefined;
  const ready = !!data;
  useEffect(() => {
    if (!ready || !detailId || Platform.OS !== "web") return;
    const device = dataRef.current?.devices.find(row => row.id === detailId);
    const item = device && researchItem(device);
    if (!item || device?.demo) return;
    void refreshResearch(item).then(next => {
      if (next.policy && !next.policyOffline) return applyPolicy(detailId, researchKey(item), next.policy);
    }).catch(() => {});
  }, [detailId, ready]);
  const closingPanel = useRef(false);
  const [incomingBackup, setIncomingBackup] = useState<BackupFile>();
  const [outgoingBackup, setOutgoingBackup] = useState<BackupFile[]>();
  const [, setClock] = useState(today());
  useEffect(() => {
    const refresh = () => setClock(today());
    const interval = setInterval(refresh, 60000);
    if (Platform.OS === "web") window.addEventListener("focus", refresh);
    return () => {
      clearInterval(interval);
      if (Platform.OS === "web") window.removeEventListener("focus", refresh);
    };
  }, []);
  const lastCompareDeviceId = useRef<string | undefined>(undefined);
  const [confirm, setConfirm] = useState<Confirmation>();
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [notifications, setNotifications] = useState(false);
  const [more, setMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    // A full reload starts at the dashboard. Back/Forward within the tab
    // restores the page and its panel without putting personal data in a URL.
    window.history.replaceState({ ...window.history.state, carefolio: home }, "");
    const onPop = (event: PopStateEvent) => {
      let next: AppLocation = event.state?.carefolio ?? home;
      const id = next.panel?.id;
      if (id && dataRef.current && !dataRef.current.devices.some((d) => d.id === id)) {
        next = { ...next, panel: undefined };
        window.history.replaceState({ ...window.history.state, carefolio: next }, "");
      }
      closingPanel.current = false;
      if (next.page === "compare") lastCompareDeviceId.current = next.compareDeviceId;
      setReviewDraft(undefined);
      setLocation(next);
      setMore(false);
      setNotifications(false);
      setConfirm(undefined);
      setIncomingBackup(undefined);
      setOutgoingBackup(undefined);
      if (next.page !== "devices") setSearch("");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  function navigate(next: AppLocation, replace = false, receiptDraft?: Receipt) {
    setRegisteredId(undefined);
    if (next.page === "compare") lastCompareDeviceId.current = next.compareDeviceId;
    if (Platform.OS === "web") {
      const state = { ...window.history.state, carefolio: next };
      if (replace) window.history.replaceState(state, "");
      else window.history.pushState(state, "");
    }
    // The open review owns its draft. Browser history stores navigation only.
    setReviewDraft(receiptDraft);
    setLocation(next);
  }
  function closePanel() {
    if (!panel) return;
    if (Platform.OS === "web" && window.history.state?.carefolio?.panel) {
      if (!closingPanel.current) {
        closingPanel.current = true;
        window.history.back();
      }
    } else {
      setReviewDraft(undefined);
      setLocation({
        ...location,
        panel: panel.kind === "register" && panel.id && panel.focusModel
          ? { kind: "detail", id: panel.id, tab: "info" }
          : undefined,
      });
    }
  }
  function notify(message: string) {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 4500);
  }
  function releaseUnusedFile(receipt?: Receipt) {
    const state = dataRef.current;
    if (!state || !receipt?.uri?.startsWith("file:")) return;
    if (state.devices.some(d => d.receipt?.uri === receipt.uri) ||
        state.receiptPhotos?.some(p => p.uri === receipt.uri)) return;
    void deleteReceipt(receipt).catch(() => {});
  }
  useEffect(() => {
    alive.current = true;
    if (Platform.OS === "web") {
      document.title = "케어폴리오 · 내 기기의 모든 기록";
      document.documentElement.lang = "ko";
      const style = document.createElement("style");
      // RN Web activates modal focus trapping and Escape on animationend.
      // Keep that event while making reduced-motion animations imperceptible.
      style.textContent =
        '@font-face{font-family:Pretendard;src:url(/fonts/PretendardVariable.woff2) format("woff2");font-weight:100 900;font-display:swap}html,body,#root{height:100%;margin:0}body{background:#F6F8FA}*{box-sizing:border-box}input:focus,textarea:focus{outline:2px solid #99BAFA;outline-offset:2px}button:focus-visible,a:focus-visible,[role=button]:focus-visible{outline:2px solid #3973EE;outline-offset:3px}::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-thumb{background:#D9E0E9;border-radius:8px}@media(prefers-reduced-motion:reduce){*{animation-duration:0.01ms!important;animation-iteration-count:1!important;transition-duration:0.01ms!important}}';
      // The hosting badge occupies a 64px strip at the foot of narrow screens.
      // Reserve that space outside the app so the native tab bar stays tappable.
      style.textContent += '@media(max-width:959px){body:has(#nl-badge-frame) #carefolio-shell{margin-bottom:max(68px,env(safe-area-inset-bottom))}}';
      document.head.appendChild(style);
    }
    (async () => {
      try {
        let initial = await loadData();
        if (!initial) {
          const seed: AppData = {
            version: 1,
            devices: makeDemo(),
            settings: { ...defaultSettings },
            seeded: true,
          };
          try {
            await saveData(seed);
            initial = seed;
          } catch (e) {
            // Two new tabs may both observe an empty store. Use the records
            // seeded by the winning tab instead of reporting a storage failure.
            if (!(e instanceof StorageConflictError)) throw e;
            initial = await loadData();
            if (!initial) throw e;
          }
        }
        if (alive.current) {
          initial = {
            ...initial,
            settings: {
              ...defaultSettings,
              ...initial.settings,
              leadDays: normalizeLeadDays(initial.settings.leadDays),
            },
          };
          dataRef.current = initial;
          setData(initial);
        }
      } catch (e) {
        if (alive.current) {
          if (e instanceof InvalidStoredRecordError) setUnreadableRecord(e);
          setLoadError(
            e instanceof InvalidStoredRecordError
              ? e.message
              : "브라우저 저장소에 접근하지 못했어요. 일반 브라우저에서 다시 열어 주세요. 기존 데이터를 덮어쓰지 않았습니다.",
          );
        }
      }
    })();
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  async function commit(next: AppData, askPermission = false) {
    if (savingRef.current)
      throw new Error("저장 중이에요. 잠시 후 다시 시도해 주세요.");
    // A valid backup can overflow limits when merged with existing records.
    // Validate the complete proposed state before any write or UI mutation.
    if (Platform.OS === "web") validateBackup(next);
    savingRef.current = true;
    setSaving(true);
    try {
      if (Platform.OS === "web") {
        const settings = await syncNotifications(next, askPermission);
        const final = { ...next, settings };
        await saveData(final);
        dataRef.current = final;
        setData(final);
        return;
      }
      await saveData(next);
      dataRef.current = next;
      setData(next);
      try {
        const settings = await syncNotifications(next, askPermission);
        const final = { ...next, settings };
        await saveData(final);
        dataRef.current = final;
        setData(final);
      } catch {
        const partial = {
          ...next,
          settings: { ...next.settings, notificationState: "error" as const },
        };
        await saveData(partial);
        dataRef.current = partial;
        setData(partial);
        notify(
          "기록은 저장했지만 알림을 갱신하지 못했어요. 설정을 확인해 주세요.",
        );
      }
    } catch (e) {
      if (e instanceof StorageConflictError) throw e;
      throw new Error(
        "저장하지 못했어요. 브라우저 저장 공간을 확인하고 다시 시도해 주세요.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  function go(next: Page, requestedDeviceId?: string) {
    if (next !== page || panel) {
      if (next === "compare") {
        const compareDeviceId = requestedDeviceId ?? lastCompareDeviceId.current ?? dataRef.current?.devices[0]?.id;
        navigate({ page: next, compareDeviceId });
      } else {
        navigate({ page: next });
      }
    }
    setMore(false);
    setNotifications(false);
    if (next !== "devices") setSearch("");
  }
  async function applyPolicy(id: string, key: string, policy: CurrentPolicy) {
    const current = dataRef.current;
    const device = current?.devices.find(d => d.id === id);
    if (!current || !device || device.demo || savingRef.current) return;
    const item = researchItem(device);
    if (!item || researchKey(item) !== key) return;
    const updated = refreshedWarranty(device, policy, today());
    const prior = device.warranty.find(w => w.item === "본체");
    if (!updated || (prior && (prior.checkedAt > policy.checkedAt ||
      (prior.expiry === updated.expiry && prior.checkedAt === updated.checkedAt &&
       prior.source === updated.source && prior.state === updated.state)))) return;
    try {
      await commit({ ...current, devices: current.devices.map(d => d.id === id
        ? { ...d, warranty: [updated, ...d.warranty.filter(w => w.item !== "본체")] } : d) });
    } catch { notify("조회한 보증 정책을 기기에 저장하지 못했어요. 제품 정보 조회에서 다시 시도해 주세요."); }
  }
  async function saveResaleComparable(id: string, value?: ResaleComparable) {
    const current = dataRef.current;
    const device = current?.devices.find(d => d.id === id);
    const item = device && researchItem(device);
    if (!current || !device?.profile || !item ||
      (value && (value.identityKey !== researchKey(item) || value.grade !== device.profile.grade))) {
      throw new Error("기기 상태가 바뀌었어요. 현재 모델과 외관을 확인해 주세요.");
    }
    const profile = { ...device.profile };
    if (value) profile.resaleComparable = value;
    else delete profile.resaleComparable;
    await commit({
      ...current,
      devices: current.devices.map(d => d.id === id ? { ...d, profile } : d),
    });
  }
  async function saveDevice(d: Device) {
    d = { ...d, demo: false };
    const current = dataRef.current!;
    const exists = current.devices.find((x) => x.id === d.id);
    await commit({
      ...current,
      devices: exists
        ? current.devices.map((x) => (x.id === d.id ? d : x))
        : [d, ...current.devices],
    });
    releaseUnusedFile(exists?.receipt);
    if (!exists) setRegisteredId(d.id);
    const item = researchItem(d);
    const previous = exists && researchItem(exists);
    if (Platform.OS === "web" && item && (!previous || researchKey(previous) !== researchKey(item))) {
      void refreshResearch(item).then(result => {
        if (result.policy && !result.policyOffline) return applyPolicy(d.id, researchKey(item), result.policy);
      }).catch(() => {});
    }
    notify(exists ? "기기 정보를 저장했어요." : "새 기기를 등록했어요.");
  }
  async function archivePhoto(receipt: Receipt, details: PaperReceiptDetails = {}, id = uid()) {
    const current = dataRef.current!;
    if (!isPaperReceipt(receipt) || !receipt.uri) throw new Error("보관할 영수증 사진을 선택해 주세요.");
    const photo: ArchivedReceiptPhoto = {
      id, kind: "receipt", uri: receipt.uri, name: receipt.name,
      mime: receipt.mime, createdAt: receipt.createdAt, ...details,
    };
    await commit({ ...current, receiptPhotos: [photo, ...(current.receiptPhotos ?? [])] });
    navigate({ page: "receipts" }, true);
    notify("영수증 사진을 보관했어요.");
  }
  async function updatePhoto(photo: ArchivedReceiptPhoto) {
    const current = dataRef.current!;
    const photos = current.receiptPhotos ?? [];
    if (!photos.some(p => p.id === photo.id)) throw new Error("사진을 찾을 수 없어요. 보관함을 다시 열어 주세요.");
    await commit({ ...current, receiptPhotos: photos.map(p => p.id === photo.id ? photo : p) });
    notify("사진 정보를 저장했어요.");
  }
  async function removePhoto(photo: ArchivedReceiptPhoto) {
    const current = dataRef.current!;
    await commit({ ...current, receiptPhotos: (current.receiptPhotos ?? []).filter(p => p.id !== photo.id) });
    releaseUnusedFile(photo);
    notify("보관한 사진을 삭제했어요.");
  }
  function removeDevice(d: Device) {
    setConfirm({
      title: "이 기기를 삭제할까요?",
      body: `${d.name}의 구매 정보, 영수증과 수리 기록이 함께 삭제돼요.`,
      danger: true,
      action: async () => {
        const current = dataRef.current!;
        await commit({
          ...current,
          devices: current.devices.filter((x) => x.id !== d.id),
        });
        profileDrafts.set(d.id);
        closePanel();
        releaseUnusedFile(d.receipt);
        notify("기기를 삭제했어요.");
      },
    });
  }
  async function calendar() {
    try {
      const n = await exportCalendar(dataRef.current!);
      notify(
        n
          ? `${n}개의 보증 일정을 내보냈어요. 캘린더에서 파일을 가져와 주세요.`
          : "현재 이후의 보증 알림 일정이 없어요.",
      );
    } catch {
      notify("캘린더 파일을 내보내지 못했어요.");
    }
  }
  async function backup() {
    try {
      const parts = await exportBackup(dataRef.current!);
      if (parts) setOutgoingBackup(parts);
      else notify("영수증 원본을 포함한 백업 파일을 내보냈어요.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "백업 파일을 만들지 못했어요.");
    }
  }
  async function restore() {
    try {
      const imported = await importBackup();
      if (imported) setIncomingBackup(imported);
    } catch (e) {
      notify(e instanceof Error ? e.message : "백업 파일을 읽지 못했어요.");
    }
  }
  function clear() {
    setConfirm({
      title: "모든 데이터를 삭제할까요?",
      body: "등록한 기기, 영수증 원본, 보증·수리·비교 기록, 참고가격 자료와 작성 중인 새 기기 입력을 삭제해요. 임시 입력은 백업에 포함되지 않아요.",
      danger: true,
      action: async () => {
        const current = dataRef.current!;
        await commit({
          ...current,
          devices: [],
          receiptPhotos: [],
          referencePrices: [],
          settings: { ...current.settings, reminders: false },
          seeded: true,
        });
        for (const d of current.devices) {
          profileDrafts.set(d.id);
          releaseUnusedFile(d.receipt);
        }
        for (const photo of current.receiptPhotos ?? []) releaseUnusedFile(photo);
        const draftFiles = await registrationRecovery.clearAll();
        for (const receipt of draftFiles) releaseUnusedFile(receipt);
        closePanel();
        notify("모든 기기 기록을 삭제했어요.");
      },
    });
  }
  async function toggleDemo() {
    const current = dataRef.current!;
    const has = current.devices.some((d) => d.demo);
    try {
      await commit({
        ...current,
        devices: has
          ? current.devices.filter((d) => !d.demo)
          : [...current.devices, ...makeDemo()],
      });
      if (has) for (const d of current.devices) {
        if (d.demo) profileDrafts.set(d.id);
      }
      notify(
        has
          ? "샘플 기기를 삭제했어요. 내 기기 기록은 남아 있어요."
          : "시연용 샘플 기기를 추가했어요.",
      );
    } catch (e) {
      notify(String(e));
    }
  }
  async function reminder(enabled: boolean, leads?: number[]) {
    try {
      const current = dataRef.current!;
      if (leads && !leads.length) {
        notify("알림 기준을 하나 이상 선택해 주세요.");
        return;
      }
      await commit(
        {
          ...current,
          settings: {
            ...current.settings,
            reminders: enabled,
            leadDays: leads ?? current.settings.leadDays,
          },
        },
        enabled,
      );
      notify(
        enabled ? "앱 내 보증 알림을 켰어요." : "앱 내 보증 알림을 껐어요.",
      );
    } catch (e) {
      notify(String(e));
    }
  }
  if (!data)
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.bg,
          padding: 30,
          gap: 20,
        }}
      >
        <Logo />
        {loadError ? (
          <>
            <Txt color={C.muted} style={{ textAlign: "center" }}>
              {loadError}
            </Txt>
            {unreadableRecord && (
              <View style={{ gap: 10, maxWidth: 460 }}>
                <Txt size={16}>
                  기기와 영수증 원문이 담긴 진단용 사본을 개인 보관함에 저장할
                  수 있어요. 정상 백업은 별도 브라우저 프로필의 설정에서
                  복원하세요.
                </Txt>
                <Button
                  variant="secondary"
                  onPress={async () => {
                    try {
                      await exportText(
                        `carefolio-recovery-${today()}.json`,
                        JSON.stringify({
                          kind: "carefolio-recovery",
                          record: unreadableRecord.record,
                        }),
                      );
                      setRecoveryStatus(
                        "사본 다운로드를 요청했어요. 저장 위치를 확인해 주세요.",
                      );
                    } catch {
                      setRecoveryStatus(
                        "사본을 만들지 못했어요. 이 프로필의 사이트 데이터를 보관해 주세요.",
                      );
                    }
                  }}
                >
                  진단용 사본 내보내기
                </Button>
                {recoveryStatus ? (
                  <Txt size={16} accessibilityLiveRegion="polite">
                    {recoveryStatus}
                  </Txt>
                ) : null}
              </View>
            )}
            <Button
              onPress={() =>
                Platform.OS === "web" ? window.location.reload() : undefined
              }
            >
              다시 시도
            </Button>
          </>
        ) : (
          <ActivityIndicator color={C.blue} />
        )}
      </View>
    );
  const selected = panel?.id ? data.devices.find((d) => d.id === panel.id) : undefined;
  const personalDevices = data.devices.filter((d) => !d.demo);
  const registered = personalDevices.find((d) => d.id === registeredId);
  const due = personalDevices
    .flatMap((d) =>
      coverageItems(d).map((w) => ({ d, w, days: daysUntil(w.expiry) })),
    )
    .filter(
      (r) =>
        r.w.state !== "needs-check" &&
        r.days !== undefined &&
        r.days >= 0 &&
        r.days <= Math.max(...data.settings.leadDays),
    );
  const title =
    page === "settings"
      ? "설정"
      : (navigation.find((n) => n.id === page)?.label ?? "");
  const props: ScreenProps = {
    data,
    onAdd: () => navigate({ ...location, panel: { kind: "register" } }),
    onDetail: (d, tab = "info") => navigate({ ...location, panel: { kind: "detail", id: d.id, tab } }),
    onPage: go,
    onChange: commit,
    notify,
    onExport: backup,
    onImport: restore,
    onCalendar: calendar,
    onClear: clear,
    onDemo: toggleDemo,
    onReminder: reminder,
  };
  return (
    <View nativeID="carefolio-shell" style={{ flex: 1, flexDirection: "row", backgroundColor: C.bg }}>
      <StatusBar style="dark" />
      {desktop ? (
        <ScrollView
          style={{
            width: 224,
            flexGrow: 0,
            flexShrink: 0,
            backgroundColor: C.white,
            borderRightWidth: 1,
            borderColor: C.line,
          }}
          contentContainerStyle={{
            flexGrow: 1,
            padding: 23,
            paddingTop: 31,
            gap: 37,
          }}
        >
          <Logo />
          <View style={{ gap: 5 }}>
            <Txt
              size={13}
              color="#A6AFBC"
              weight="600"
              style={{
                paddingHorizontal: 12,
                letterSpacing: 1,
                marginBottom: 9,
              }}
            >
              MY WORKSPACE
            </Txt>
            {navigation.map((n) => (
              <Pressable
                key={n.id}
                accessibilityRole="button"
                accessibilityState={{ selected: page === n.id }}
                onPress={() => go(n.id)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 13,
                  paddingVertical: 13,
                  gap: 12,
                  borderRadius: 10,
                  backgroundColor:
                    page === n.id
                      ? C.softBlue
                      : pressed
                        ? "#F7F9FB"
                        : "transparent",
                })}
              >
                <Icon
                  name={n.icon}
                  color={page === n.id ? C.blue : C.muted}
                  size={19}
                />
                <Txt
                  size={16}
                  weight={page === n.id ? "600" : "500"}
                  color={page === n.id ? C.blue : "#768092"}
                >
                  {n.label}
                </Txt>
                {n.id === "devices" ? (
                  <View
                    style={{
                      marginLeft: "auto",
                      backgroundColor: page === n.id ? "#DDE9FF" : "#F0F3F7",
                      borderRadius: 5,
                      paddingHorizontal: 6,
                    }}
                  >
                    <Txt size={13} color={page === n.id ? C.blue : C.muted}>
                      {personalDevices.length}
                    </Txt>
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <View
            style={{
              backgroundColor: "#F8FAFD",
              borderRadius: 13,
              padding: 16,
              gap: 10,
            }}
          >
            <View
              style={{
                padding: 8,
                backgroundColor: "#E9F0FC",
                borderRadius: 10,
                alignSelf: "flex-start",
              }}
            >
              <Icon name="shield" color={C.blue} size={19} />
            </View>
            <Txt size={15} weight="600">
              가볍게 기록하고, 꼼꼼하게 관리해요
            </Txt>
            <Txt size={13} color={C.muted}>
              내 기기와 더 오래 함께해요.
            </Txt>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => go("settings")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              padding: 10,
              backgroundColor: page === "settings" ? C.softBlue : "transparent",
              borderRadius: 10,
            }}
          >
            <Icon
              name="settings"
              color={page === "settings" ? C.blue : C.muted}
            />
            <Txt size={16} color={page === "settings" ? C.blue : C.muted}>
              설정
            </Txt>
          </Pressable>
          <View style={{ height: 1, backgroundColor: C.line }} />
          <Row>
            <View
              style={{
                width: 33,
                height: 33,
                borderRadius: 12,
                backgroundColor: "#EAF0FA",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Txt size={15} color="#6382B3" weight="700">
                CF
              </Txt>
            </View>
            <View>
              <Txt size={15} weight="600">
                나의 케어폴리오
              </Txt>
              <Txt size={13} color={C.muted}>
                개인 워크스페이스
              </Txt>
            </View>
          </Row>
        </ScrollView>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row
          style={{
            height: desktop ? 76 : 66,
            paddingHorizontal: desktop ? 35 : 20,
            borderBottomWidth: 1,
            borderColor: C.line,
            backgroundColor: C.white,
            justifyContent: "space-between",
            zIndex: 20,
          }}
        >
          {desktop ? (
            <Row style={{ gap: 8 }}>
              <Txt size={15} color="#9CA5B2">
                내 워크스페이스
              </Txt>
              <Icon name="right" size={12} color="#B8C0CC" />
              <Txt size={15} weight="600">
                {title}
              </Txt>
            </Row>
          ) : (
            <Logo small />
          )}
          <Row style={{ gap: desktop ? 21 : 12 }}>
            {desktop ? (
              <View
                style={{
                  width: 250,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: "#F5F7FA",
                  borderRadius: 9,
                  paddingHorizontal: 12,
                }}
              >
                <Icon name="search" size={16} />
                <TextInput
                  accessibilityLabel="전체 기기 검색"
                  placeholder="내 기기 검색"
                  value={search}
                  onChangeText={(v) => {
                    setSearch(v);
                    if (v) go("devices");
                  }}
                  style={{
                    paddingVertical: 10,
                    fontFamily: font,
                    fontSize: 16,
                    color: C.ink,
                    flex: 1,
                  }}
                />
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="알림함"
              onPress={() => {
                setNotifications((v) => !v);
                setMore(false);
              }}
              style={{ padding: 7 }}
            >
              <Icon name="bell" size={21} />
              {due.length && data.settings.reminders ? (
                <View
                  style={{
                    position: "absolute",
                    right: 7,
                    top: 4,
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: C.blue,
                  }}
                />
              ) : null}
            </Pressable>
            {desktop ? (
              <View style={{ height: 24, width: 1, backgroundColor: C.line }} />
            ) : null}
            {desktop ? (
              <Button small icon="plus" onPress={props.onAdd}>
                기기 등록
              </Button>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="기기 등록"
                onPress={props.onAdd}
                style={{
                  padding: 8,
                  backgroundColor: C.softBlue,
                  borderRadius: 10,
                }}
              >
                <Icon name="plus" color={C.blue} />
              </Pressable>
            )}
          </Row>
        </Row>
        {notifications ? (
          <View
            style={{
              position: "absolute",
              top: desktop ? 68 : 60,
              right: 20,
              width: Math.min(width - 40, 355),
              zIndex: 100,
              backgroundColor: C.white,
              borderWidth: 1,
              borderColor: C.line,
              borderRadius: 15,
              padding: 20,
              gap: 14,
              boxShadow: "0 10px 35px rgba(28,47,80,0.12)",
            }}
          >
            <Row style={{ justifyContent: "space-between" }}>
              <Txt weight="700">보증 알림</Txt>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="알림함 닫기"
                onPress={() => setNotifications(false)}
              >
                <Icon name="close" size={17} />
              </Pressable>
            </Row>
            {!data.settings.reminders ? (
              <>
                <Txt size={15} color={C.muted}>
                  앱 내 보증 알림이 꺼져 있어요. 설정에서 켤 수 있어요.
                </Txt>
                <Button
                  small
                  variant="secondary"
                  onPress={() => go("settings")}
                >
                  알림 설정
                </Button>
              </>
            ) : due.length ? (
              due.map(({ d, w, days }) => (
                <Pressable
                  key={`${d.id}-${w.key}`}
                  onPress={() => {
                    props.onDetail(d);
                    setNotifications(false);
                  }}
                  style={{
                    gap: 5,
                    padding: 12,
                    backgroundColor: "#FFFAF1",
                    borderRadius: 10,
                  }}
                >
                  <Txt size={15} weight="600">
                    {d.name} · {w.item}
                  </Txt>
                  <Txt size={14} color={C.amber}>
                    {days}일 후 예상 보증 만료
                  </Txt>
                </Pressable>
              ))
            ) : (
              <Txt size={15} color={C.muted}>
                곧 만료되는 보증이 없어요.
              </Txt>
            )}
          </View>
        ) : null}
        {registered && !panel ? (
          <Row style={{ paddingHorizontal: desktop ? 35 : 18, paddingVertical: 10, gap: 8, backgroundColor: C.softBlue }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt size={13} color={C.muted} accessibilityLiveRegion="polite">방금 등록한 기기</Txt>
              <Txt size={16} weight="700" numberOfLines={1}>{registered.name}</Txt>
            </View>
            <Button small onPress={() => props.onDetail(registered)}>등록한 기기 상세 보기</Button>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="등록 완료 안내 닫기"
              onPress={() => setRegisteredId(undefined)}
              style={{ padding: 8 }}
            >
              <Icon name="close" size={16} />
            </Pressable>
          </Row>
        ) : null}
        <ScrollView
          key={page}
          contentContainerStyle={{
            paddingHorizontal: desktop ? 35 : 18,
            paddingTop: desktop ? 30 : 23,
            paddingBottom: desktop ? 30 : 100,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 1210,
              alignSelf: "center",
              gap: 22,
            }}
          >
            {data.devices.some((d) => d.demo) ? (
              <Row
                style={{
                  paddingVertical: 9,
                  paddingHorizontal: 13,
                  backgroundColor: "#EEF3F9",
                  borderRadius: 9,
                  justifyContent: "space-between",
                  gap: 7,
                  flexWrap: "wrap",
                }}
              >
                <Row style={{ gap: 7, flex: 1, minWidth: 190 }}>
                  <Icon name="info" size={14} color="#7B8EA8" />
                  <Txt size={13} color="#7B8EA8">
                    {personalDevices.length
                      ? "시연용 샘플과 직접 등록한 기기가 함께 있어요."
                      : "시연용 샘플 기기가 포함돼 있어요. 내 기기를 등록해 시작하세요."}
                  </Txt>
                </Row>
                <Pressable
                  accessibilityRole="button"
                  onPress={toggleDemo}
                  disabled={saving}
                >
                  <Txt size={13} weight="600" color="#6886B0">
                    샘플 삭제
                  </Txt>
                </Pressable>
              </Row>
            ) : null}
            {page === "home" ? (
              <Dashboard {...props} />
            ) : page === "devices" ? (
              <Devices {...props} query={search} onQueryChange={setSearch} />
            ) : page === "warranty" ? (
              <Warranties {...props} />
            ) : page === "receipts" ? (
              <Receipts {...props} onUpdatePhoto={updatePhoto} onRemovePhoto={removePhoto} />
            ) : page === "compare" ? (
              <Comparison
                {...props}
                deviceId={location.compareDeviceId ?? data.devices[0]?.id}
                onChooseDevice={(compareDeviceId) => navigate({ ...location, compareDeviceId }, true)}
              />
            ) : page === "support" ? (
              <Support {...props} />
            ) : (
              <SettingsScreen {...props} />
            )}
            {desktop ? (
              <Row
                style={{
                  justifyContent: "space-between",
                  marginTop: 10,
                  paddingTop: 17,
                  borderTopWidth: 1,
                  borderColor: C.line,
                }}
              >
                <Txt size={13} color="#A5AEBC">
                  © 2026 carefolio. 내 기기의 모든 기록.
                </Txt>
                <Txt size={13} color="#A5AEBC">
                  기록은 현재 브라우저에 안전하게 보관돼요.
                </Txt>
              </Row>
            ) : null}
          </View>
        </ScrollView>
        {!desktop ? (
          <View
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              minHeight: 75,
              paddingBottom: 12,
              paddingTop: 9,
              flexDirection: "row",
              justifyContent: "space-around",
              borderTopWidth: 1,
              borderColor: C.line,
              backgroundColor: C.white,
            }}
          >
            {[
              { id: "home" as Page, label: "홈", icon: "home" },
              { id: "devices" as Page, label: "내 기기", icon: "devices" },
              { id: "warranty" as Page, label: "보증", icon: "shield" },
              { id: "receipts" as Page, label: "영수증", icon: "receipt" },
            ].map((n) => (
              <Pressable
                key={n.id}
                accessibilityRole="button"
                accessibilityState={{ selected: page === n.id }}
                onPress={() => go(n.id)}
                style={{
                  alignItems: "center",
                  gap: 4,
                  paddingHorizontal: 13,
                  paddingVertical: 6,
                }}
              >
                <Icon
                  name={n.icon}
                  color={page === n.id ? C.blue : "#98A2B1"}
                  size={21}
                />
                <Txt
                  size={13}
                  weight={page === n.id ? "600" : "400"}
                  color={page === n.id ? C.blue : "#98A2B1"}
                >
                  {n.label}
                </Txt>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => setMore((v) => !v)}
              style={{ alignItems: "center", gap: 4, padding: 6 }}
            >
              <Icon
                name="settings"
                color={
                  more || ["settings", "support", "compare"].includes(page)
                    ? C.blue
                    : "#98A2B1"
                }
                size={21}
              />
              <Txt size={13} color={more ? C.blue : "#98A2B1"}>
                더보기
              </Txt>
            </Pressable>
          </View>
        ) : null}
        {more && !desktop ? (
          <View
            style={{
              position: "absolute",
              bottom: 80,
              right: 15,
              width: 205,
              borderRadius: 15,
              backgroundColor: C.white,
              padding: 10,
              borderWidth: 1,
              borderColor: C.line,
              boxShadow: "0 4px 24px rgba(25,42,69,0.15)",
            }}
          >
            {[
              {
                p: "compare" as Page,
                label: "수리·교체 비교",
                icon: "compare",
              },
              { p: "support" as Page, label: "AS 도우미", icon: "support" },
              { p: "settings" as Page, label: "설정", icon: "settings" },
            ].map((n) => (
              <Pressable
                key={n.p}
                accessibilityRole="button"
                onPress={() => go(n.p)}
                style={{ flexDirection: "row", gap: 12, padding: 14 }}
              >
                <Icon name={n.icon} size={19} />
                <Txt size={16}>{n.label}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {panel?.kind === "register" && !panel.id ? (
        <NewDeviceRegistration
          recovery={registrationRecovery}
          onClose={closePanel}
          onSave={saveDevice}
          onArchivePhoto={archivePhoto}
          notify={notify}
          releaseFile={releaseUnusedFile}
          isRegistered={id => {
            const current = dataRef.current;
            return Boolean(current?.devices.some(d => d.id === id) ||
              current?.receiptPhotos?.some(p => p.id === id));
          }}
        />
      ) : panel?.kind === "register" && selected ? (
        <Register
          initial={
            selected && reviewDraft
              ? { ...selected, receipt: reviewDraft }
              : selected
          }
          reviewReceipt={Boolean(reviewDraft)}
          focusModel={panel.focusModel}
          onArchivePhoto={archivePhoto}
          onClose={closePanel}
          onSave={saveDevice}
          notify={notify}
        />
      ) : panel?.kind === "detail" && selected ? (
        <Detail
          device={selected}
          profileDrafts={profileDrafts}
          initialTab={panel.tab}
          onClose={closePanel}
          onUpdate={saveDevice}
          onPolicy={applyPolicy}
          references={data.referencePrices ?? []}
          onComparable={(value) => saveResaleComparable(selected.id, value)}
          onReviewReceipt={(device) => {
            navigate(
              { ...location, panel: { kind: "register", id: device.id } },
              true,
              device.receipt,
            );
          }}
          onDelete={() => removeDevice(selected)}
          onEdit={(field) => {
            const focusModel = field === "model";
            navigate({
              ...location,
              panel: { kind: "register", id: selected.id, focusModel },
            }, !focusModel);
          }}
          onCompare={() => go("compare", selected.id)}
          notify={notify}
        />
      ) : null}
      {outgoingBackup ? (
        <Sheet title="대용량 백업 내보내기" onClose={() => setOutgoingBackup(undefined)}>
          <BackupDownloads parts={outgoingBackup} />
          <Button variant="secondary" onPress={() => setOutgoingBackup(undefined)}>닫기</Button>
        </Sheet>
      ) : null}
      {incomingBackup ? (
        <BackupRestore
          current={data}
          incoming={incomingBackup.data}
          volume={incomingBackup.volume}
          onClose={() => setIncomingBackup(undefined)}
          onRestore={async (imported) => {
            const current = dataRef.current!;
            await commit({
              ...imported,
              settings: {
                ...imported.settings,
                notificationIds: current.settings.notificationIds,
              },
            });
            const kept = new Set(imported.devices);
            for (const d of current.devices) {
              if (!kept.has(d)) profileDrafts.set(d.id);
              releaseUnusedFile(d.receipt);
            }
            for (const photo of current.receiptPhotos ?? []) releaseUnusedFile(photo);
            closePanel();
            notify("백업 데이터를 복원했어요.");
          }}
        />
      ) : null}
      {confirm ? (
        <Confirm
          title={confirm.title}
          body={confirm.body}
          danger={confirm.danger}
          busy={confirmBusy}
          onCancel={() => !confirmBusy && setConfirm(undefined)}
          onConfirm={async () => {
            setConfirmBusy(true);
            try {
              await confirm.action();
              setConfirm(undefined);
            } catch (e) {
              notify(e instanceof Error ? e.message : "처리하지 못했어요.");
            } finally {
              setConfirmBusy(false);
            }
          }}
        />
      ) : null}
      {toast ? (
        <View
          accessibilityRole="alert"
          style={{
            position: "absolute",
            bottom: desktop ? 30 : 90,
            left: desktop ? 250 : 20,
            right: 20,
            alignItems: "center",
            pointerEvents: "none",
            zIndex: 9999,
          }}
        >
          <View
            style={{
              backgroundColor: "#27364E",
              paddingHorizontal: 20,
              paddingVertical: 13,
              borderRadius: 12,
              maxWidth: 610,
              boxShadow: "0 7px 25px rgba(17,32,56,0.18)",
            }}
          >
            <Txt size={15} color="white" style={{ textAlign: "center" }}>
              {toast}
            </Txt>
          </View>
        </View>
      ) : null}
    </View>
  );
}
