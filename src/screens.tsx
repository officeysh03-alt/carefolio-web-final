import { ComparisonHistory } from "./ComparisonHistory";
import { HomePreview } from "./HomePreview";
import { ReceiptPhotoArchive } from "./ReceiptPhotoArchive";
import { ReferencePricesPanel } from "./ReferencePricesPanel";
import { ReferenceCSVImport } from "./ReferenceCSVImport";
import { recommendResalePrice, usableResaleComparable } from "./resale-estimate";
import { deriveCareActions, hasPurchaseEvidence } from "./actions";
import { uid, coverageItems, type CostComparison } from "./domain";
import React, { useState } from "react";
import {
  View,
  Pressable,
  ScrollView,
  TextInput,
  Linking,
  Platform,
  Switch,
  useWindowDimensions,
} from "react-native";
import {
  C,
  Txt,
  Icon,
  Button,
  Card,
  Badge,
  Row,
  Empty,
  ProductArt,
  Field,
  Choices,
  font,
} from "./ui";
import {
  categories,
  brands,
  support,
  warrantyStatus,
  daysUntil,
  displayDate,
  displayPurchaseDate,
  displayPurchasePrice,
  money,
  parseWonInput,
  today,
  compareCosts,
  type Device,
  type ArchivedReceiptPhoto,
  type AppData,
  type Brand,
} from "./domain";
export type Page =
  | "home"
  | "devices"
  | "warranty"
  | "receipts"
  | "compare"
  | "support"
  | "settings";
export const navigation: Array<{ id: Page; label: string; icon: string }> = [
  { id: "home", label: "대시보드", icon: "home" },
  { id: "devices", label: "내 기기", icon: "devices" },
  { id: "warranty", label: "보증 관리", icon: "shield" },
  { id: "receipts", label: "영수증 보관함", icon: "receipt" },
  { id: "compare", label: "수리·교체 비교", icon: "compare" },
  { id: "support", label: "AS 도우미", icon: "support" },
];
export type ScreenProps = {
  data: AppData;
  onAdd: () => void;
  onDetail: (d: Device, tab?: "info" | "receipt" | "profile") => void;
  onPage: (p: Page) => void;
  onChange: (data: AppData) => Promise<void>;
  notify: (message: string) => void;
  onExport: () => void;
  onImport: () => void;
  onCalendar: () => void;
  onClear: () => void;
  onDemo: () => void;
  onReminder: (enabled: boolean, leads?: number[]) => void;
};
export function SectionTitle({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
      <View style={{ gap: 3, maxWidth: "100%" }}>
        <Txt size={21} weight="700" style={{ letterSpacing: -0.6 }}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt size={15} color={C.muted}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
    </Row>
  );
}
export function DeviceCard({
  device,
  onPress,
  compact = false,
}: {
  device: Device;
  onPress: () => void;
  compact?: boolean;
}) {
  const status = warrantyStatus(device);
  const tone =
    status.key === "active"
      ? "green"
      : status.key === "soon"
        ? "amber"
        : "gray";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${device.name} 상세 보기`}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 150,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: pressed ? "#C4D6F7" : C.line,
        backgroundColor: C.white,
        opacity: pressed ? 0.85 : 1,
        overflow: "hidden",
      })}
    >
      <View
        style={{
          height: compact ? 125 : 160,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: device.brand === "Samsung" ? "#F1F5F9" : "#F5F6F8",
        }}
      >
        <ProductArt
          category={device.category}
          brand={device.brand}
          width={compact ? 150 : 210}
          height={compact ? 114 : 152}
        />
        <View style={{ position: "absolute", left: 16, top: 14 }}>
          <Txt size={13} color="#8E97A3" weight="600">
            {device.brand.toUpperCase()}
          </Txt>
        </View>
        {device.demo ? (
          <View style={{ position: "absolute", right: 12, top: 12 }}>
            <Badge tone="gray">샘플</Badge>
          </View>
        ) : null}
      </View>
      <View style={{ padding: compact ? 14 : 19, gap: 9 }}>
        <Row style={{ justifyContent: "space-between", gap: 3 }}>
          <Txt
            size={compact ? 16 : 17}
            weight="700"
            numberOfLines={1}
            style={{ flex: 1 }}
          >
            {device.name}
          </Txt>
          <Icon name="right" size={15} />
        </Row>
        <Txt size={14} color={C.muted}>
          {categories[device.category]} ·{" "}
          {device.purchaseDateUnknown
            ? "구매일 알 수 없음"
            : `${displayPurchaseDate(device)} 구매`}
        </Txt>
        <View
          style={{ height: 1, backgroundColor: C.line, marginVertical: 4 }}
        />
        <Row
          style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}
        >
          <Badge tone={tone}>{status.label}</Badge>
          <Txt size={15} color={status.color} weight="600">
            {status.days === undefined
              ? "공식 조회 필요"
              : status.days < 0
                ? "기간 종료"
                : `D-${status.days}`}
          </Txt>
        </Row>
      </View>
    </Pressable>
  );
}
function Metric({
  icon,
  title,
  value,
  unit,
  hint,
  tint = C.blue,
}: {
  icon: string;
  title: string;
  value: number;
  unit: string;
  hint: string;
  tint?: string;
}) {
  return (
    <Card style={{ flex: 1, minWidth: 130, padding: 18, borderRadius: 14 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Txt size={15} color={C.muted} weight="500">
          {title}
        </Txt>
        <Icon name={icon} color={tint} size={18} />
      </Row>
      <Row style={{ gap: 5, marginTop: 8 }}>
        <Txt
          size={29}
          weight="700"
          style={{ lineHeight: 34, letterSpacing: -1 }}
        >
          {value}
        </Txt>
        <Txt size={15} color={C.muted}>
          {unit}
        </Txt>
      </Row>
      <Txt size={13} color="#99A2AF" style={{ marginTop: 4 }}>
        {hint}
      </Txt>
    </Card>
  );
}
export function Dashboard(p: ScreenProps) {
  const { width } = useWindowDimensions();
  const mobile = width < 760;
  const devices = p.data.devices.filter((d) => !d.demo);
  const hasRealDevices = devices.length > 0;
  const previewDevices = hasRealDevices ? devices : p.data.devices;
  const showingSamples = !hasRealDevices && previewDevices.length > 0;
  const soon = devices.filter((d) => warrantyStatus(d).key === "soon");
  const active = devices.filter((d) =>
    ["soon", "active"].includes(warrantyStatus(d).key),
  );
  const receipts = devices.filter((d) => hasPurchaseEvidence(d.receipt));
  const careActions = deriveCareActions(devices).slice(0, 3);
  return (
    <View style={{ gap: 25 }}>
      <Row
        style={{
          justifyContent: "space-between",
          alignItems: "flex-end",
          flexWrap: "wrap",
        }}
      >
        <View style={{ gap: 5 }}>
          <Txt
            size={mobile ? 29 : 33}
            weight="700"
            style={{ letterSpacing: -1.1 }}
          >
            내 기기를 위한 작은 습관
          </Txt>
        </View>
        <Txt size={15} color={C.muted}>
          {new Intl.DateTimeFormat("ko-KR", {
            month: "long",
            day: "numeric",
            weekday: "long",
          }).format(new Date())}
        </Txt>
      </Row>
      <HomePreview notify={p.notify} onRegister={p.onAdd} />
      <View
        style={{
          backgroundColor: "#EAF1FF",
          borderRadius: 18,
          padding: mobile ? 21 : 28,
          minHeight: 150,
          overflow: "hidden",
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        <View style={{ flex: 1, gap: 8, zIndex: 1 }}>
          <Txt
            size={mobile ? 23 : 27}
            weight="700"
            style={{ letterSpacing: -0.8 }}
          >
            {hasRealDevices
              ? `관리 중인 기기 ${devices.length}대`
              : "첫 기기를 등록해 보세요"}
          </Txt>
          <Txt size={16} color="#405475">
            {hasRealDevices
              ? "기기를 선택하면 구매 증빙과 보증·수리 기록을 확인할 수 있어요."
              : Platform.OS === "web"
                ? "영수증 사진·PDF나 주문내역으로 시작하세요. 영수증이 없어도 직접 입력할 수 있어요."
                : "영수증 사진이나 주문내역으로 시작하세요. 영수증이 없어도 직접 입력할 수 있어요."}
          </Txt>
          <View style={{ alignSelf: "flex-start", marginTop: 5 }}>
            <Button small icon="plus" onPress={p.onAdd}>
              새 기기 등록하기
            </Button>
          </View>
        </View>
        {!mobile ? (
          <View
            style={{
              width: 215,
              alignItems: "center",
              transform: [{ rotate: "-7deg" }],
            }}
          >
            <View
              style={{
                width: 135,
                height: 140,
                borderRadius: 18,
                backgroundColor: "rgba(255,255,255,0.7)",
                padding: 17,
                transform: [{ rotate: "13deg" }],
                boxShadow: "0 14px 25px rgba(74,114,171,0.12)",
              }}
            >
              <Row>
                <Icon name="shield" color={C.blue} size={25} />
                <Txt size={15} weight="700">
                  CARE LOG
                </Txt>
              </Row>
              <View
                style={{
                  height: 1,
                  backgroundColor: "#DDE7F9",
                  marginVertical: 15,
                }}
              />
              <View
                style={{
                  height: 7,
                  width: 70,
                  borderRadius: 3,
                  backgroundColor: "#CDDBF2",
                }}
              />
              <View
                style={{
                  height: 6,
                  width: 95,
                  borderRadius: 3,
                  backgroundColor: "#DEE7F6",
                  marginTop: 9,
                }}
              />
              <Row style={{ marginTop: 17, gap: 5 }}>
                <View
                  style={{
                    width: 17,
                    height: 17,
                    backgroundColor: "#E2F4E8",
                    borderRadius: 10,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name="check" size={12} color={C.green} />
                </View>
                <Txt size={13} color={C.green}>
                  보증 일정 보관
                </Txt>
              </Row>
            </View>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Metric
          icon="devices"
          title="등록한 기기"
          value={devices.length}
          unit="대"
          hint="직접 등록한 기기 기준"
        />
        <Metric
          icon="shield"
          title="보증 기간 내"
          value={active.length}
          unit="대"
          hint="예상 본체 보증 기준"
          tint={C.green}
        />
        <Metric
          icon="clock"
          title="만료 임박"
          value={soon.length}
          unit="대"
          hint="30일 이내 확인해 주세요"
          tint={C.amber}
        />
        <Metric
          icon="receipt"
          title="보관한 영수증"
          value={receipts.length + (p.data.receiptPhotos?.length ?? 0)}
          unit="건"
          hint="기기 구매 증빙과 따로 보관한 사진"
        />
      </View>
      <Card style={{ gap: 16 }}>
        <SectionTitle
          title="지금 챙길 일"
          subtitle="내 기기에서 우선 확인할 일을 최대 3개 모았어요."
        />
        {careActions.length ? (
          careActions.map((action) => (
            <Pressable
              key={action.device.id}
              accessibilityRole="button"
              accessibilityLabel={`관리할 일: ${action.device.name} · ${action.title}`}
              onPress={() =>
                p.onDetail(
                  action.device,
                  action.kind === "receipt" ? "receipt" : "info",
                )
              }
              style={({ pressed }) => ({
                padding: 16,
                borderRadius: 12,
                backgroundColor: pressed ? "#E4EDFC" : C.bg,
                gap: 7,
              })}
            >
              <Row style={{ justifyContent: "space-between", gap: 12 }}>
                <Txt size={16} weight="700" style={{ flex: 1 }}>
                  {action.device.name}
                </Txt>
                <Icon name="right" size={16} color={C.blue} />
              </Row>
              <Txt
                size={16}
                weight="600"
                color={action.kind === "expiring" ? C.amber : C.blue}
              >
                {action.title}
              </Txt>
              <Txt size={15} color={C.muted}>
                {action.description}
              </Txt>
            </Pressable>
          ))
        ) : (
          <View style={{ gap: 8 }}>
            <Txt size={16} color={C.muted}>
              {hasRealDevices
                ? "지금 우선 확인할 일이 없어요. 보증 조건은 제조사에서 최종 확인해 주세요."
                : "기기를 등록하면 보증 확인이나 구매 증빙 보완이 필요한 기기를 여기에 표시해요."}
            </Txt>
          </View>
        )}
      </Card>
      <View
        style={{
          flexDirection: width >= 1160 ? "row" : "column",
          gap: 24,
          alignItems: "stretch",
        }}
      >
        <View style={{ flex: 1, gap: 16 }}>
          <SectionTitle
            title={showingSamples ? "샘플 기기 둘러보기" : "내 기기"}
            subtitle={
              showingSamples
                ? "샘플 기기 정보를 수정해 저장하면 내 기기에 포함돼요."
                : undefined
            }
            right={
              <Button
                variant="ghost"
                small
                icon="arrow"
                onPress={() => p.onPage("devices")}
              >
                전체 보기
              </Button>
            }
          />
          {!previewDevices.length ? (
            <Card>
              <Empty
                title="등록한 기기가 없어요"
                body="등록을 마치면 이곳에 기기 카드가 표시돼요."
              />
            </Card>
          ) : (
            <View style={{ gap: 16 }}>
              {[0, 2].map((start) =>
                previewDevices.slice(start, start + 2).length ? (
                  <View key={start} style={{ flexDirection: "row", gap: 16 }}>
                    {previewDevices.slice(start, start + 2).map((d) => (
                      <DeviceCard
                        key={d.id}
                        device={d}
                        onPress={() => p.onDetail(d)}
                        compact={mobile}
                      />
                    ))}
                    {previewDevices.slice(start, start + 2).length === 1 ? (
                      <View style={{ flex: 1 }} />
                    ) : null}
                  </View>
                ) : null,
              )}
            </View>
          )}
        </View>
        <View style={{ width: width >= 1160 ? 292 : undefined, gap: 18 }}>
          <Card style={{ padding: 21, gap: 18 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Txt size={18} weight="700">
                미리 챙기는 보증
              </Txt>
              <View
                style={{
                  backgroundColor: "#FFF6E7",
                  padding: 7,
                  borderRadius: 9,
                }}
              >
                <Icon name="bell" color={C.amber} size={18} />
              </View>
            </Row>
            {soon.length ? (
              soon.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={() => p.onDetail(d)}
                  accessibilityRole="button"
                  style={{
                    padding: 15,
                    backgroundColor: "#FFFAF1",
                    borderRadius: 12,
                    gap: 7,
                  }}
                >
                  <Row style={{ justifyContent: "space-between" }}>
                    <Txt size={15} color={C.amber} weight="600">
                      본체 보증 만료 예정
                    </Txt>
                    <Txt size={14} color={C.amber} weight="600">
                      D-{warrantyStatus(d).days}
                    </Txt>
                  </Row>
                  <Txt weight="700">{d.name}</Txt>
                  <Txt size={14} color={C.muted}>
                    {displayDate(d.warranty[0]?.expiry)}
                  </Txt>
                </Pressable>
              ))
            ) : (
              <Txt color={C.muted} size={15}>
                30일 이내 만료 예정인 기기가 없어요.
              </Txt>
            )}
            <Txt size={14} color={C.muted}>
              예상 만료일 전에 공식 보증 상태를 확인해 주세요.
            </Txt>
            <Button
              variant="secondary"
              small
              icon="calendar"
              disabled={!hasRealDevices}
              onPress={p.onCalendar}
            >
              보증 일정을 캘린더로
            </Button>
          </Card>
          <Card style={{ padding: 21, gap: 15 }}>
            <Txt size={18} weight="700">
              필요할 때 바로
            </Txt>
            {[
              {
                icon: "receipt",
                title: "영수증 보관함",
                desc: "AS에 필요한 구매 증빙",
                page: "receipts" as Page,
              },
              {
                icon: "support",
                title: "공식 AS 센터 찾기",
                desc: "내 제품에 맞는 서비스 안내",
                page: "support" as Page,
              },
              {
                icon: "compare",
                title: "수리할까, 교체할까?",
                desc: "비용을 나란히 비교하기",
                page: "compare" as Page,
              },
            ].map((x, i) => (
              <Pressable
                key={x.title}
                accessibilityRole="button"
                onPress={() => p.onPage(x.page)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 6,
                }}
              >
                <View
                  style={{
                    backgroundColor: "#F3F6FB",
                    padding: 10,
                    borderRadius: 11,
                  }}
                >
                  <Icon name={x.icon} size={19} color="#6D86B0" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt size={15} weight="600">
                    {x.title}
                  </Txt>
                  <Txt size={13} color={C.muted}>
                    {x.desc}
                  </Txt>
                </View>
                <Icon name="right" size={14} />
              </Pressable>
            ))}
          </Card>
          <View style={{ padding: 18, gap: 6 }}>
            <Row style={{ gap: 6 }}>
              <Icon name="info" size={14} />
              <Txt size={14} weight="600" color={C.muted}>
                기록은 이 브라우저에 보관돼요
              </Txt>
            </Row>
            <Txt size={14} color="#99A2AF">
              다른 기기로 옮기기 전, 설정에서 백업 파일을 내보내 주세요.
            </Txt>
          </View>
        </View>
      </View>
    </View>
  );
}
export function Devices(
  p: ScreenProps & { query: string; onQueryChange: (v: string) => void },
) {
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("recent");
  const { width } = useWindowDimensions();
  const list = p.data.devices.filter(
    (d) =>
      (category === "all" || d.category === category) &&
      `${d.name} ${d.model} ${d.brand}`
        .toLowerCase()
        .includes(p.query.toLowerCase()),
  );
  const sorted = [...list].sort((a, b) =>
    sort === "warranty"
      ? (warrantyStatus(a).days ?? 99999) - (warrantyStatus(b).days ?? 99999)
      : (b.purchaseDateUnknown ? "" : b.purchaseDate).localeCompare(
          a.purchaseDateUnknown ? "" : a.purchaseDate,
        ),
  );
  const columns = width >= 1400 ? 3 : 2;
  return (
    <View style={{ gap: 23 }}>
      <SectionTitle
        title="내 기기"
        subtitle={`등록한 기기 ${p.data.devices.filter((d) => !d.demo).length}대 · 샘플 ${p.data.devices.filter((d) => d.demo).length}대`}
        right={
          <Button icon="plus" onPress={p.onAdd}>
            기기 등록
          </Button>
        }
      />
      <Row style={{ flexWrap: "wrap" }}>
        <View
          style={{
            flex: 1,
            minWidth: 180,
            flexDirection: "row",
            alignItems: "center",
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: 11,
            backgroundColor: C.white,
            paddingHorizontal: 13,
            gap: 8,
          }}
        >
          <Icon name="search" size={18} />
          <TextInput
            accessibilityLabel="기기 검색"
            placeholder="기기명, 모델명, 브랜드로 검색"
            value={p.query}
            onChangeText={p.onQueryChange}
            style={{
              flex: 1,
              paddingVertical: 13,
              fontFamily: font,
              fontSize: 16,
              color: C.ink,
            }}
          />
        </View>
        <Button
          variant="secondary"
          small
          icon="compare"
          onPress={() =>
            setSort((s) => (s === "recent" ? "warranty" : "recent"))
          }
        >
          {sort === "recent" ? "최근 구매순" : "보증 만료순"}
        </Button>
      </Row>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
        {[
          { value: "all", label: "전체" },
          ...Object.entries(categories).map(([value, label]) => ({
            value,
            label,
          })),
        ].map((c) => (
          <Button
            key={c.value}
            small
            variant={category === c.value ? "primary" : "secondary"}
            onPress={() => setCategory(c.value)}
          >
            {c.label}
          </Button>
        ))}
      </View>
      {sorted.length ? (
        <View style={{ gap: 18 }}>
          {Array.from(
            { length: Math.ceil(sorted.length / columns) },
            (_, i) => (
              <View key={i} style={{ flexDirection: "row", gap: 16 }}>
                {sorted.slice(i * columns, i * columns + columns).map((d) => (
                  <DeviceCard
                    key={d.id}
                    device={d}
                    compact={width < 760}
                    onPress={() => p.onDetail(d)}
                  />
                ))}
                {Array.from(
                  {
                    length: Math.max(
                      0,
                      columns -
                        sorted.slice(i * columns, i * columns + columns).length,
                    ),
                  },
                  (_, j) => (
                    <View key={j} style={{ flex: 1 }} />
                  ),
                )}
              </View>
            ),
          )}
        </View>
      ) : (
        <Card>
          <Empty
            title={
              p.data.devices.length
                ? "검색 결과가 없어요"
                : "아직 등록한 기기가 없어요"
            }
            body="기기를 등록하면 보증 정보도 함께 관리할 수 있어요."
            action={
              <Button onPress={p.onAdd} icon="plus">
                기기 등록
              </Button>
            }
          />
        </Card>
      )}
    </View>
  );
}
export function Warranties(p: ScreenProps) {
  const [filter, setFilter] = useState("all");
  const rows = p.data.devices
    .flatMap((d) =>
      coverageItems(d).map((w) => ({
        d,
        w,
        days: w.state === "needs-check" ? undefined : daysUntil(w.expiry),
      })),
    )
    .sort((a, b) => (a.days ?? 99999) - (b.days ?? 99999));
  const shown = rows.filter(
    (r) =>
      filter === "all" ||
      (filter === "soon" &&
        r.days !== undefined &&
        r.days >= 0 &&
        r.days <= 30) ||
      (filter === "check" && r.w.state === "needs-check"),
  );
  return (
    <View style={{ gap: 23 }}>
      <SectionTitle
        title="보증 관리"
        subtitle="구매 보증과 부품 보증을 따로 확인해요."
        right={
          <Button icon="calendar" variant="secondary" onPress={p.onCalendar}>
            캘린더로 내보내기
          </Button>
        }
      />
      <Card
        style={{ backgroundColor: C.softBlue, borderColor: "#DCE7FC", gap: 10 }}
      >
        <Row>
          <Icon name="shield" color={C.blue} />
          <Txt weight="700" color={C.blue}>
            예상 날짜와 제조사 확인 날짜를 구분해요
          </Txt>
        </Row>
        <Txt size={15} color="#6F82A2">
          등록 정보로 계산한 날짜는 예상값이에요. 기기 상세 화면에서 공식 보증
          조회 후 만료일을 수정할 수 있어요.
        </Txt>
      </Card>
      <Row>
        {[
          { key: "all", label: "전체 보증" },
          { key: "soon", label: "30일 이내 만료" },
          { key: "check", label: "확인 필요" },
        ].map((f) => (
          <Button
            small
            key={f.key}
            variant={filter === f.key ? "primary" : "secondary"}
            onPress={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
      </Row>
      <View style={{ gap: 12 }}>
        {shown.map(({ d, w, days }) => (
          <Card key={`${d.id}-${w.key}`} style={{ padding: 19 }}>
            <Row style={{ flexWrap: "wrap" }}>
              <View
                style={{
                  width: 43,
                  height: 43,
                  borderRadius: 12,
                  backgroundColor: "#F2F5FA",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon
                  name={
                    d.category === "laptop"
                      ? "laptop"
                      : d.category === "audio"
                        ? "audio"
                        : "phone"
                  }
                  color="#7291BD"
                />
              </View>
              <View style={{ flex: 1, minWidth: 130, gap: 3 }}>
                <Txt weight="700">
                  {d.name} · {w.item}
                </Txt>
                <Txt size={14} color={C.muted}>
                  {"reconfirmationRequired" in w && w.reconfirmationRequired
                    ? "재확인 필요 · 이전 공식 확인값 보존"
                    : w.state === "confirmed"
                      ? "제조사 확인"
                      : w.state === "estimated"
                        ? "구매 정보로 추정"
                        : "제조사 확인 필요"}
                  {d.demo ? " · 샘플" : ""}
                </Txt>
              </View>
              <View style={{ gap: 3, alignItems: "flex-end" }}>
                <Txt size={16} weight="600">
                  {"reconfirmationRequired" in w && w.reconfirmationRequired
                    ? "이전 확인: "
                    : ""}
                  {displayDate(w.expiry)}
                </Txt>
                <Txt
                  size={14}
                  color={
                    days !== undefined && days <= 30 && days >= 0
                      ? C.amber
                      : C.muted
                  }
                >
                  {days === undefined
                    ? "공식 조회 필요"
                    : days < 0
                      ? `${Math.abs(days)}일 전 만료`
                      : days === 0
                        ? "오늘 만료"
                        : `${days}일 남음`}
                </Txt>
              </View>
              <Button small variant="secondary" onPress={() => p.onDetail(d)}>
                자세히
              </Button>
            </Row>
          </Card>
        ))}
        {!shown.length ? (
          <Card>
            <Empty
              title="해당하는 보증이 없어요"
              body="기기를 등록하면 보증 일정이 여기에 표시돼요."
            />
          </Card>
        ) : null}
      </View>
    </View>
  );
}
export function Receipts(p: ScreenProps & {
  onUpdatePhoto: (photo: ArchivedReceiptPhoto) => Promise<void>;
  onRemovePhoto: (photo: ArchivedReceiptPhoto) => Promise<void>;
}) {
  const list = p.data.devices.filter((d) => d.receipt);
  return (
    <View style={{ gap: 23 }}>
      <SectionTitle
        title="영수증 보관함"
        subtitle="매장 영수증 사진을 보관하고, 구매일과 보증 기간을 입력해 기한을 확인하세요."
        right={
          <Button icon="plus" onPress={p.onAdd}>
            영수증 추가
          </Button>
        }
      />
      <Card style={{ backgroundColor: "#F0F6F3", gap: 8 }}>
        <Row>
          <Icon name="folder" color={C.green} />
          <Txt weight="700" color={C.green}>
            내 영수증은 내 브라우저에
          </Txt>
        </Row>
        <Txt size={15} color="#6D8F80">
          선택한 이미지와 텍스트를 이 브라우저에 저장해요. 사이트 데이터 삭제
          전에는 반드시 백업해 주세요.
        </Txt>
      </Card>
      <ReceiptPhotoArchive photos={p.data.receiptPhotos ?? []} onUpdate={p.onUpdatePhoto} onRemove={p.onRemovePhoto} />
      {list.length ? (
        <View style={{ gap: 13 }}>
          {list.map((d) => (
            <Pressable
              key={d.id}
              accessibilityRole="button"
              onPress={() => p.onDetail(d)}
            >
              <Card style={{ padding: 21 }}>
                <Row>
                  <View
                    style={{
                      width: 50,
                      height: 61,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 10,
                      backgroundColor: C.softBlue,
                    }}
                  >
                    <Icon
                      name={d.receipt?.uri ? "image" : "receipt"}
                      color={C.blue}
                      size={26}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Txt weight="700">{d.name}</Txt>
                    <Txt size={15} color={C.muted}>
                      {d.store || "구매처 미입력"} · {displayPurchaseDate(d)}
                    </Txt>
                    <Txt size={14} color="#9AA3B0">
                      {d.receipt?.name}
                      {d.receipt?.kind === "label"
                        ? " · 제품 라벨 (구매 증빙 아님)"
                        : ""}
                      {d.demo ? " · 샘플" : ""}
                    </Txt>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 6 }}>
                    <Txt weight="600">{displayPurchasePrice(d)}</Txt>
                    <Icon name="right" size={16} />
                  </View>
                </Row>
              </Card>
            </Pressable>
          ))}
        </View>
      ) : !p.data.receiptPhotos?.length ? (
        <Card>
          <Empty
            title="아직 보관한 영수증이 없어요"
            body="사진을 선택하거나 온라인 영수증 텍스트를 가져와 보세요."
            action={
              <Button onPress={p.onAdd} icon="upload">
                영수증 등록
              </Button>
            }
          />
        </Card>
      ) : null}
    </View>
  );
}
export function Comparison(
  p: ScreenProps & { deviceId?: string; onChooseDevice: (id: string) => void },
) {
  const [totalEntry, setRepair] = useState("");
  const [itemized, setItemized] = useState(false);
  const [parts, setParts] = useState("");
  const [serviceFee, setServiceFee] = useState("");
  const partValue = parseWonInput(parts);
  const serviceValue = parseWonInput(serviceFee);
  const breakdown =
    itemized && partValue !== undefined && serviceValue !== undefined
      ? { parts: partValue, service: serviceValue }
      : undefined;
  const repair = itemized
    ? breakdown
      ? String(breakdown.parts + breakdown.service)
      : ""
    : totalEntry;
  const [replace, setReplace] = useState("");
  const [resale, setResale] = useState("");
  const [type, setType] = useState("new");
  const [reason, setReason] = useState("");
  const [source, setSource] = useState("");
  const selected = p.data.devices.find((d) => d.id === p.deviceId);
  const condition = selected?.profile?.resaleCondition;
  const storedRepairQuote = condition?.level === "functional" && Number.isSafeInteger(condition.repairCostWon) && condition.repairCostWon! >= 0 ? condition.repairCostWon : undefined;
  const references = p.data.referencePrices ?? [];
  const resaleSuggestion = selected ? recommendResalePrice(selected, references, undefined, today(), usableResaleComparable(selected, references)?.priceWon) : undefined;
  const domesticResale = resaleSuggestion?.status === "ready" && resaleSuggestion.currency === "KRW" ? resaleSuggestion : undefined;
  const [result, setResult] = useState<ReturnType<typeof compareCosts>>();
  const { width } = useWindowDimensions();
  const [comparisonBusy, setComparisonBusy] = useState(false);
  const [draftDeviceId, setDraftDeviceId] = useState(selected?.id);
  if (draftDeviceId !== selected?.id) {
    // A bound quote belongs to its device. An unassigned quote can be kept
    // when the user first chooses where to save it.
    setDraftDeviceId(selected?.id);
    if (draftDeviceId !== undefined) {
      setItemized(false);
      setParts("");
      setServiceFee("");
      setRepair("");
      setReplace("");
      setResale("");
      setReason("");
      setSource("");
      setType("new");
      setResult(undefined);
    }
  }
  function readPrices() {
    function invalidAmount(label: string) {
      setResult(undefined);
      p.notify(
        `${label} 입력값을 확인해 주세요. 0원부터 100억 원까지 정수로 입력할 수 있어요.`,
      );
      return undefined;
    }
    if (itemized && partValue === undefined) return invalidAmount("부품비");
    if (itemized && serviceValue === undefined)
      return invalidAmount("기술료·기타 비용");
    const repairPrice = parseWonInput(repair);
    if (repairPrice === undefined)
      return invalidAmount(itemized ? "견적 합계" : "확인한 수리비");
    const replacement = parseWonInput(replace);
    if (replacement === undefined) return invalidAmount("교체 제품 가격");
    const sale = parseWonInput(resale, true);
    if (sale === undefined) return invalidAmount("현재 기기 예상 판매가");
    return { repair: repairPrice, replacement, resale: sale };
  }
  async function saveComparison() {
    if (!selected || !result) return;
    const prices = readPrices();
    if (!prices) return;
    const record = {
      id: uid(),
      date: today(),
      ...prices,
      ...(breakdown ? { breakdown } : {}),
      replacementType: type as "new" | "used",
      reason: reason.trim(),
      source: source.trim(),
    };
    if (
      (selected.comparisons ?? []).some(
        (c) =>
          c.date === record.date &&
          c.repair === record.repair &&
          c.breakdown?.parts === record.breakdown?.parts &&
          c.breakdown?.service === record.breakdown?.service &&
          c.replacement === record.replacement &&
          c.resale === record.resale &&
          c.reason === record.reason &&
          c.source === record.source &&
          c.replacementType === record.replacementType,
      )
    ) {
      p.notify("같은 비교가 이미 저장되어 있어요.");
      return;
    }
    setComparisonBusy(true);
    try {
      await p.onChange({
        ...p.data,
        devices: p.data.devices.map((d) =>
          d.id === selected.id
            ? {
                ...d,
                demo: false,
                comparisons: [...(d.comparisons ?? []), record],
              }
            : d,
        ),
      });
      p.notify("비교 결과를 기기에 저장했어요.");
    } catch (e) {
      p.notify(
        e instanceof Error ? e.message : "비교 결과를 저장하지 못했어요.",
      );
    } finally {
      setComparisonBusy(false);
    }
  }
  function loadComparison(record: CostComparison) {
    setItemized(!!record.breakdown);
    setParts(record.breakdown ? String(record.breakdown.parts) : "");
    setServiceFee(record.breakdown ? String(record.breakdown.service) : "");
    setRepair(String(record.repair));
    setReplace(String(record.replacement));
    setResale(String(record.resale));
    setType(record.replacementType);
    setReason(record.reason);
    setSource(record.source);
    setResult(compareCosts(record.repair, record.replacement, record.resale));
  }
  function calculate() {
    const prices = readPrices();
    if (prices)
      setResult(compareCosts(prices.repair, prices.replacement, prices.resale));
  }
  return (
    <View style={{ gap: 24 }}>
      <SectionTitle
        title="수리할까, 교체할까?"
        subtitle="확인한 가격을 입력하고 비용을 나란히 비교해 보세요."
      />
      <View style={{ flexDirection: width > 1000 ? "row" : "column", gap: 24 }}>
        <Card style={{ flex: 1, gap: 22 }}>
          <Choices
            label="비교할 기기"
            value={selected?.id ?? ""}
            onChange={(id) => {
              if (id !== selected?.id) p.onChooseDevice(id);
            }}
            options={p.data.devices.map((d) => ({
              value: d.id,
              label: d.name,
            }))}
          />
          {!selected ? (
            <Txt size={15} color={C.muted}>
              {p.data.devices.length
                ? "이전 비교 대상이 삭제됐어요. 비교할 기기를 선택하면 입력한 금액으로 저장할 수 있어요."
                : "등록한 기기가 없어도 비용을 비교할 수 있어요."}
            </Txt>
          ) : null}
          <View style={{ height: 1, backgroundColor: C.line }} />
          {selected?.repairs.length ? (
            <Button
              small
              variant="secondary"
              onPress={() => {
                const latest = [...selected.repairs].sort((a, b) =>
                  b.date.localeCompare(a.date),
                )[0];
                setRepair(String(latest.cost));
                setItemized(false);
                setParts("");
                setServiceFee("");
                setReason(latest.part);
                setSource(`수리 기록 · ${displayDate(latest.date)}`);
                setResult(undefined);
              }}
            >
              최근 수리비 가져오기
            </Button>
          ) : null}
          {storedRepairQuote !== undefined && (
            <Button small variant="secondary" onPress={() => {
              setRepair(String(storedRepairQuote)); setItemized(false); setParts(""); setServiceFee("");
              if (condition?.details) setReason(condition.details);
              setSource(previous => [previous, "판매 상태에 기록한 확인 수리 견적"].filter(Boolean).filter((value, index, all) => all.indexOf(value) === index).join(" / "));
              setResult(undefined);
            }}>
              판매 하자 수리 견적 {money(storedRepairQuote)}원 가져오기
            </Button>
          )}
          <Field
            label="고장 증상 · 교체 부품"
            value={reason}
            onChange={setReason}
            placeholder="예: 액정 파손, 배터리 교체"
          />
          <Choices
            label="수리 견적 입력 방식"
            value={itemized ? "items" : "total"}
            options={[
              { value: "total", label: "총액 입력" },
              { value: "items", label: "부품비·기술료 입력" },
            ]}
            onChange={(v) => {
              setItemized(v === "items");
              setResult(undefined);
            }}
          />
          {itemized ? (
            <>
              <Field
                label="부품비 (원)"
                value={parts}
                onChange={(v) => {
                  setParts(v);
                  setResult(undefined);
                }}
                number
                required
              />
              <Field
                label="기술료·기타 비용 (원)"
                value={serviceFee}
                onChange={(v) => {
                  setServiceFee(v);
                  setResult(undefined);
                }}
                number
                required
                hint="무상으로 확인한 항목은 0을 입력하세요."
              />
              {parseWonInput(repair) !== undefined ? (
                <Txt weight="600">견적 합계 {money(Number(repair))}원</Txt>
              ) : null}
            </>
          ) : (
            <Field
              label="확인한 수리비 (원)"
              value={repair}
              onChange={(v) => {
                setRepair(v);
                setResult(undefined);
              }}
              number
              placeholder="예: 250000"
              required
              hint="부품비·기술료·출장비 포함 여부를 확인해 주세요."
            />
          )}
          <Choices
            label="교체할 제품"
            value={type}
            onChange={setType}
            options={[
              { value: "new", label: "새 제품" },
              { value: "used", label: "중고 제품" },
            ]}
          />
          <Field
            label="교체 제품 가격 (원)"
            value={replace}
            onChange={(v) => {
              setReplace(v);
              setResult(undefined);
            }}
            number
            placeholder="예: 1200000"
            required
          />
          <Field
            label="현재 기기 예상 판매가 (원)"
            value={resale}
            onChange={(v) => {
              setResale(v);
              setResult(undefined);
            }}
            number
            placeholder="판매 계획이 없으면 0"
          />
          {domesticResale && (
            <Button small variant="secondary" onPress={() => {
              setResale(String(domesticResale.suggested));
              setSource(previous => [previous, `추천 판매가 참고 (${domesticResale.basisLabel})`].filter(Boolean).filter((value, index, all) => all.indexOf(value) === index).join(" / "));
              setResult(undefined);
            }}>
              추천 판매가 {money(domesticResale.suggested)}원 가져오기
            </Button>
          )}
          <Field
            label="가격 출처 · 확인일 (선택)"
            value={source}
            onChange={setSource}
            placeholder="예: 서비스센터 견적 · 2026.10.12"
          />
          <Button onPress={calculate} icon="compare">
            비용 비교하기
          </Button>
        </Card>
        <View style={{ flex: 1, gap: 18 }}>
          {result ? (
            <Card style={{ gap: 24, borderColor: "#DCE6FB" }}>
              <Badge>직접 입력한 가격 기준</Badge>
              {selected ? (
                <Button
                  small
                  disabled={comparisonBusy}
                  icon="check"
                  onPress={saveComparison}
                >
                  {comparisonBusy ? "저장 중…" : "이 비교를 기기에 저장"}
                </Button>
              ) : null}
              <View style={{ gap: 5 }}>
                <Txt size={25} weight="700">
                  {result.saving === 0
                    ? "두 비용이 같아요"
                    : result.choice === "repair"
                      ? "수리 비용이 더 낮아요"
                      : "교체 비용이 더 낮아요"}
                </Txt>
                <Txt size={16} color={C.muted}>
                  {result.saving === 0
                    ? "사용 상태와 필요한 기능도 함께 살펴보세요."
                    : `${money(result.saving)}원을 아낄 수 있어요.`}
                </Txt>
              </View>
              {[
                {
                  label: "수리 비용",
                  value: Number(repair.replaceAll(",", "")),
                  color: C.blue,
                },
                { label: "교체 순비용", value: result.net, color: "#91A8D1" },
              ].map((v) => (
                <View key={v.label} style={{ gap: 9 }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Txt size={15} color={C.muted}>
                      {v.label}
                    </Txt>
                    <Txt weight="700">{money(v.value)}원</Txt>
                  </Row>
                  {result.net >= 0 && (
                    <View
                      style={{
                        height: 12,
                        borderRadius: 5,
                        backgroundColor: "#F0F3F8",
                        overflow: "hidden",
                      }}
                    >
                      <View
                        style={{
                          height: 12,
                          borderRadius: 5,
                          backgroundColor: v.color,
                          width: `${(v.value / Math.max(Number(repair.replaceAll(",", "")), result.net, 1)) * 100}%`,
                        }}
                      />
                    </View>
                  )}
                </View>
              ))}
              <Txt size={14} color={C.muted}>
                교체 순비용 = 교체 제품 가격 − 현재 기기 예상 판매가
              </Txt>
              {result.net < 0 && (
                <Txt size={15} color={C.muted}>
                  예상 판매가가 교체 제품 가격보다 {money(-result.net)}원
                  높아요.
                </Txt>
              )}
              <View style={{ height: 1, backgroundColor: C.line }} />
              <Txt size={15} color={C.muted}>
                사용 기간, 수리 후 보증, 배터리 상태도 함께 고려해 주세요. 예상
                판매가는 실제 거래 금액과 다를 수 있어요.
              </Txt>
              {source ? (
                <Txt size={14} color={C.muted}>
                  가격 출처: {source}
                </Txt>
              ) : null}
            </Card>
          ) : (
            <Card
              style={{
                minHeight: 300,
                alignItems: "center",
                justifyContent: "center",
                gap: 15,
              }}
            >
              <View
                style={{
                  padding: 22,
                  borderRadius: 22,
                  backgroundColor: C.softBlue,
                }}
              >
                <Icon name="compare" size={38} color={C.blue} />
              </View>
              <Txt size={20} weight="700">
                숫자로 비교하면 더 명확해요
              </Txt>
              <Txt size={15} color={C.muted} style={{ textAlign: "center" }}>
                수리비와 교체 가격을 입력하면{"\n"}실제로 필요한 비용을 비교해
                드려요.
              </Txt>
            </Card>
          )}
          <Card style={{ gap: 14, padding: 21 }}>
            <Row>
              <Icon name="info" size={18} color={C.blue} />
              <Txt size={16} weight="700">
                수리비는 공식 안내에서 확인해요
              </Txt>
            </Row>
            <Txt size={15} color={C.muted}>
              정확한 비용은 제품 점검 후 확정돼요. 실시간 가격 추적은 아직
              제공하지 않아요.
            </Txt>
            {selected && support[selected.brand].repair ? (
              <Button
                small
                variant="secondary"
                icon="external"
                onPress={() =>
                  Linking.openURL(support[selected.brand].repair).catch(() =>
                    p.notify("공식 안내를 열지 못했어요."),
                  )
                }
              >
                {support[selected.brand].label} 비용 안내
              </Button>
            ) : null}
          </Card>
        </View>
      </View>
      <ReferenceCSVImport
        observations={p.data.referencePrices ?? []}
        onChange={(referencePrices) =>
          p.onChange({ ...p.data, referencePrices })
        }
        notify={p.notify}
      />
      <ReferencePricesPanel
        key={selected?.id ?? "no-device"}
        device={selected}
        observations={p.data.referencePrices ?? []}
        onChange={(referencePrices) =>
          p.onChange({ ...p.data, referencePrices })
        }
        onDetails={p.onDetail}
        notify={p.notify}
      />
      {selected ? (
        <ComparisonHistory
          records={selected.comparisons ?? []}
          onLoad={loadComparison}
          onRemove={async (recordId) => {
            await p.onChange({
              ...p.data,
              devices: p.data.devices.map((d) =>
                d.id === selected.id
                  ? {
                      ...d,
                      comparisons: (d.comparisons ?? []).filter(
                        (c) => c.id !== recordId,
                      ),
                    }
                  : d,
              ),
            });
            p.notify("비교 기록을 삭제했어요.");
          }}
        />
      ) : null}
    </View>
  );
}
export function Support(p: ScreenProps) {
  const [brand, setBrand] = useState<Brand>("Samsung");
  const service = support[brand];
  const foreign = p.data.devices.filter(
    (d) => d.country !== "대한민국" || d.condition !== "new",
  );
  return (
    <View style={{ gap: 24 }}>
      <SectionTitle
        title="AS 도우미"
        subtitle="내 제품에 맞는 공식 서비스로 연결해요."
      />
      <Choices
        label="제조사 선택"
        options={brands.map((b) => ({
          value: b,
          label: b === "Samsung" ? "삼성전자" : b,
        }))}
        value={brand}
        onChange={setBrand}
      />
      <Card style={{ gap: 22 }}>
        <Row>
          <View
            style={{
              padding: 14,
              borderRadius: 14,
              backgroundColor: C.softBlue,
            }}
          >
            <Icon name="support" size={30} color={C.blue} />
          </View>
          <View style={{ gap: 3, flexShrink: 1 }}>
            <Txt size={22} weight="700">
              {service.label}
            </Txt>
            <Txt size={15} color={C.muted}>
              공식 페이지에서 모델별 지원 범위를 확인해요.
            </Txt>
          </View>
        </Row>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {[
            {
              title: "보증 상태 확인",
              desc: "제조사가 안내하는 모델별 보증 조건",
              icon: "shield",
              url: service.warranty,
            },
            {
              title: service.centerLabel,
              desc: service.center
                ? Platform.OS === "web" ? "제조사 사이트가 새 탭에서 열려요." : "제조사 사이트에서 확인하세요."
                : "제품 보증서에서 제조사나 국내 유통사를 확인해 주세요.",
              icon: "support",
              url: service.center,
            },
            {
              title: "수리 안내 확인",
              desc: "접수 방법과 비용 안내",
              icon: "receipt",
              url: service.repair,
            },
          ].map((s) => (
            <Pressable
              key={s.title}
              accessibilityRole="link"
              onPress={() =>
                s.url
                  ? Linking.openURL(s.url).catch(() =>
                      p.notify("공식 페이지를 열지 못했어요."),
                    )
                  : p.notify(
                      "제품 제조사의 공식 고객지원에 직접 확인해 주세요.",
                    )
              }
              style={{
                flex: 1,
                minWidth: 180,
                padding: 20,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: 13,
                gap: 12,
              }}
            >
              <Row style={{ justifyContent: "space-between" }}>
                <Icon name={s.icon} color={C.blue} />
                <Icon name="external" size={15} />
              </Row>
              <Txt weight="600">{s.title}</Txt>
              <Txt size={14} color={C.muted}>
                {s.desc}
              </Txt>
            </Pressable>
          ))}
        </View>
      </Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20 }}>
        <Card style={{ flex: 1, minWidth: 250, gap: 18 }}>
          <Txt size={19} weight="700">
            방문 전, 이것만 챙겨요
          </Txt>
          {[
            "정확한 모델명과 일련번호 확인",
            "구매 영수증 · 배송일 증빙 준비",
            "데이터 백업 및 개인정보 정리",
            "센터의 취급 제품 · 운영시간 확인",
          ].map((x, i) => (
            <Row key={x}>
              <View
                style={{
                  width: 23,
                  height: 23,
                  backgroundColor: C.softBlue,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Txt size={14} color={C.blue} weight="700">
                  {i + 1}
                </Txt>
              </View>
              <Txt size={15} color="#667387">
                {x}
              </Txt>
            </Row>
          ))}
          <Button
            variant="ghost"
            small
            icon="receipt"
            onPress={() => p.onPage("receipts")}
          >
            내 영수증 확인하기
          </Button>
        </Card>
        <Card
          style={{
            flex: 1,
            minWidth: 250,
            gap: 14,
            backgroundColor: "#FFFBF4",
            borderColor: "#F5E9D5",
          }}
        >
          <Row>
            <Icon name="globe" color={C.amber} />
            <Txt size={19} weight="700">
              해외 · 중고 구매라면
            </Txt>
          </Row>
          <Txt size={15} color="#947C5A">
            국내 AS 가능 여부와 무상 보증은 구매 국가, 모델, 계약에 따라
            달라져요. 영수증과 모델 정보를 준비해 제조사에 확인해 주세요.
          </Txt>
          {foreign.length ? (
            foreign.map((d) => (
              <Button
                key={d.id}
                variant="secondary"
                small
                onPress={() => p.onDetail(d)}
              >
                {d.name} · 확인 필요
              </Button>
            ))
          ) : (
            <Txt size={14} color={C.muted}>
              등록된 해외·중고 구매 기기가 없어요.
            </Txt>
          )}
        </Card>
      </View>
    </View>
  );
}
export function SettingsScreen(p: ScreenProps) {
  return (
    <View style={{ gap: 24 }}>
      <SectionTitle title="설정" subtitle="내 기록과 알림을 관리해요." />
      <Card style={{ gap: 22 }}>
        <SectionTitle title="보증 만료 알림" />
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ flex: 1, gap: 5 }}>
            <Txt weight="600">앱 내 보증 알림 표시</Txt>
            <Txt size={15} color={C.muted}>
              선택한 기간 이내에 만료되는 보증을 알림함에 표시해요.
            </Txt>
          </View>
          <Switch
            accessibilityLabel="보증 만료 알림"
            value={p.data.settings.reminders}
            onValueChange={p.onReminder}
            trackColor={{ false: "#D7DEEA", true: C.blue }}
          />
        </Row>
        <View style={{ gap: 9 }}>
          <Txt size={15} color={C.muted}>
            알림 기준
          </Txt>
          <Row style={{ flexWrap: "wrap" }}>
            {[30, 7, 1].map((n) => (
              <Button
                key={n}
                small
                variant={
                  p.data.settings.leadDays.includes(n) ? "primary" : "secondary"
                }
                onPress={() => {
                  const next = p.data.settings.leadDays.includes(n)
                    ? p.data.settings.leadDays.filter((x) => x !== n)
                    : [...p.data.settings.leadDays, n];
                  p.onReminder(p.data.settings.reminders, next);
                }}
              >
                만료 {n}일 전
              </Button>
            ))}
          </Row>
        </View>
        <View
          style={{
            backgroundColor: C.bg,
            padding: 15,
            borderRadius: 11,
            gap: 8,
          }}
        >
          <Txt size={15} color={C.muted}>
            웹앱은 브라우저를 닫은 동안 알림을 보내지 않아요. 캘린더 파일을
            가져오면 사용하는 캘린더에서 일정을 확인할 수 있어요.
          </Txt>
          <View style={{ alignSelf: "flex-start" }}>
            <Button
              icon="calendar"
              small
              variant="secondary"
              onPress={p.onCalendar}
            >
              캘린더로 내보내기
            </Button>
          </View>
        </View>
      </Card>
      <Card style={{ gap: 19 }}>
        <SectionTitle
          title="백업과 복원"
          subtitle="이 브라우저의 데이터를 다른 기기로 옮길 수 있어요."
        />
        <Txt size={15} color={C.muted}>
          기기, 보증, 영수증 원본, 수리 기록을 JSON 파일로 내보내요. 백업
          파일에는 개인 기록이 포함되므로 안전한 곳에 보관해 주세요.
        </Txt>
        <Row style={{ flexWrap: "wrap" }}>
          <Button icon="download" variant="secondary" onPress={p.onExport}>
            백업 파일 내보내기
          </Button>
          <Button icon="upload" variant="secondary" onPress={p.onImport}>
            백업 파일 가져오기
          </Button>
        </Row>
      </Card>
      <Card style={{ gap: 18 }}>
        <SectionTitle
          title="시연용 샘플"
          subtitle="샘플 데이터는 실제 보증 조회 결과가 아니에요."
        />
        <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <Txt size={15} color={C.muted}>
            현재 샘플 기기 {p.data.devices.filter((d) => d.demo).length}대
          </Txt>
          <Button variant="secondary" small onPress={p.onDemo}>
            {p.data.devices.some((d) => d.demo)
              ? "샘플 기기만 삭제"
              : "샘플 기기 추가"}
          </Button>
        </Row>
      </Card>
      <Card style={{ gap: 14 }}>
        <SectionTitle title="데이터 삭제" />
        <Txt size={15} color={C.muted}>
          등록한 기기와 영수증, 수리 기록을 모두 삭제해요. 삭제 전에 백업해
          주세요.
        </Txt>
        <View style={{ alignSelf: "flex-start" }}>
          <Button variant="danger" icon="trash" onPress={p.onClear}>
            전체 데이터 삭제
          </Button>
        </View>
      </Card>
      {Platform.OS === "web" && (
        <Card style={{ gap: 12 }}>
          <SectionTitle title="이용 안내" />
          <Txt size={16} color={C.muted}>
            영수증 원본 파일과 기기 기록은 지금 사용하는 브라우저에 저장돼요.
            브라우저 데이터를 지우거나 기기를 바꾸기 전에 백업해 주세요.
          </Txt>
          <Row style={{ flexWrap: "wrap", gap: 18 }}>
            <a href="/help.html" target="_blank" rel="noopener noreferrer">
              기록 보관과 문제 해결
            </a>
            <a
              href="/notices/index.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              오픈소스 이용 고지
            </a>
          </Row>
        </Card>
      )}
    </View>
  );
}
