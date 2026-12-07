import React, { useEffect, useRef, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { Button, C, Row, Txt } from "./ui";
import { ServiceLink } from "./SourceLink";
import { addYears, isDate, today, support, type Device } from "./domain";
import { catalogForDevice, type CatalogOffer } from "./product-catalog";
import { getProductSupport } from "./product-support";
import { ResalePricePanel } from "./ResalePricePanel";
import type { ResaleComparable } from "./profile";
import type { ReferencePrice } from "./reference-prices";
import {
  cachedResearch,
  domesticSearchQuery,
  researchItem,
  researchKey,
  refreshResearch,
  type CurrentPolicy,
  type MarketKind,
  type Research,
} from "./product-research";

const choices = [
  ["used", "중고가 알아보기"],
  ["parts", "부품 가격 알아보기"],
  ["alternatives", "유사 제품 추천"],
  ["service", "A/S 알아보기"],
] as const;

function Source({
  label,
  url,
  notify,
}: {
  label: string;
  url: string;
  notify: (s: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() =>
        Linking.openURL(url).catch(() =>
          notify("페이지를 열지 못했어요. 다시 시도해 주세요."),
        )
      }
    >
      <Txt color={C.blue} weight="600">
        {label} ↗
      </Txt>
    </Pressable>
  );
}
function Offers({
  rows,
  notify,
}: {
  rows: CatalogOffer[];
  notify: (s: string) => void;
}) {
  return (
    <>
      {rows.map((row) => (
        <View key={row.url} style={{ gap: 3 }}>
          <Source label={row.title} url={row.url} notify={notify} />
          <Txt weight="600">{row.price.toLocaleString("ko-KR")}원</Txt>
          <Txt size={14}>{row.note}</Txt>
          <Txt color={C.muted} size={14}>
            {row.source} · 가격 확인 {row.checkedAt}
          </Txt>
        </View>
      ))}
    </>
  );
}

export function ProductResearchPanel({
  device,
  onModel,
  onPolicy,
  references,
  onEditCondition,
  onComparable,
  notify,
}: {
  device: Device;
  onModel: () => void;
  onPolicy: (id: string, key: string, p: CurrentPolicy) => void;
  references: readonly ReferencePrice[];
  onEditCondition: () => void;
  onComparable: (value?: ResaleComparable) => Promise<void>;
  notify: (s: string) => void;
}) {
  const item = researchItem(device);
  const key = item ? researchKey(item) : "";
  const [section, setSection] = useState<MarketKind | "service">("used");
  const [snapshot, setSnapshot] = useState(() => ({ key, result: item && cachedResearch(item) }));
  const result = snapshot.key === key ? snapshot.result : undefined;
  const [busy, setBusy] = useState(false);
  const action = useRef<(force?: boolean) => void>(() => {});
  const onPolicyRef = useRef(onPolicy);
  onPolicyRef.current = onPolicy;
  useEffect(() => {
    let live = true;
    if (!item) {
      setSnapshot({key, result: undefined});
      setBusy(false);
      action.current = () => {};
      return;
    }
    setSnapshot({key, result: cachedResearch(item)});
    const run = (force = false) => {
      setBusy(true);
      refreshResearch(item, force)
        .then((next) => {
          if (!live) return;
          setSnapshot({key, result: next});
          if (next.policy && !next.policyOffline)
            onPolicyRef.current(device.id, key, next.policy);
        })
        .catch(() => {
          /* A manual retry is always available. */
        })
        .finally(() => {
          if (live) setBusy(false);
        });
    };
    action.current = run;
    run();
    const interval = setInterval(
      () => {
        if (
          typeof document === "undefined" ||
          document.visibilityState === "visible"
        )
          run();
      },
      30 * 60 * 1000,
    );
    const focused = () => run();
    if (typeof window !== "undefined")
      window.addEventListener("focus", focused);
    return () => {
      live = false;
      clearInterval(interval);
      if (typeof window !== "undefined")
        window.removeEventListener("focus", focused);
    };
  }, [device.id, key]);
  const supportInfo = getProductSupport(item || device);
  const base = support[device.brand];
  const serviceUrl = supportInfo.serviceUrl || base.center;
  const warrantyUrl = supportInfo.warrantyUrl || base.warranty;
  const local = catalogForDevice(item || { ...device, name: "", model: "" });
  const market = section === "service" ? undefined : result?.market[section];
  const attempted = market?.attemptedAt && new Date(market.attemptedAt).toLocaleString("ko-KR", {
    month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul",
  });
  const policy = result?.policy || supportInfo.policy;
  const warranty = device.warranty.find((w) => w.item === "본체");
  const eligible =
    policy &&
    device.country === "대한민국" &&
    device.condition === "new" &&
    !device.purchaseDateUnknown &&
    isDate(device.purchaseDate) &&
    device.purchaseDate <= today() &&
    !warranty?.reconfirmationRequired &&
    !warranty?.note.includes("직접 입력");
  const amounts = market?.offers.map((offer) => offer.price) || [];
  const oneMarket =
    market?.offers.length &&
    market.offers.every(
      (o) =>
        o.currency === market.offers[0].currency &&
        o.source === market.offers[0].source,
    );
  return (
    <View style={{ gap: 16 }}>
      <Txt size={19} weight="700">
        {item ? item.model : "제품 정보 조회"}
      </Txt>
      <Row style={{ flexWrap: "wrap" }}>
        {choices.map(([mode, label]) => (
          <Button
            key={mode}
            small
            variant={section === mode ? "primary" : "secondary"}
            onPress={() => setSection(mode)}
          >
            {label}
          </Button>
        ))}
      </Row>
      {section === "used" && <ResalePricePanel
        key={JSON.stringify([device.id, key, device.profile?.grade])}
        device={device} identityKey={key}
        references={references} market={result?.market.used} loading={busy}
        onEditCondition={onEditCondition} onComparable={onComparable}
      />}
      {section === "service" ? (
        <>
          {warranty?.state === "confirmed" && (
            <Txt weight="700">직접 확인한 보증 만료일 {warranty.expiry}</Txt>
          )}
          {warranty?.state === "estimated" &&
            warranty.note.includes("직접 입력") && (
              <Txt weight="700">
                직접 입력한 예상 보증 만료일 {warranty.expiry}
              </Txt>
            )}
          {policy ? (
            <>
              <Txt>
                국내 신품의 제조사 제한 보증 {policy.years}년
                {eligible && warranty?.state !== "confirmed"
                  ? ` · 구매일 기준 예상 만료일 ${addYears(device.purchaseDate, policy.years)}`
                  : ""}
              </Txt>
              <Txt size={14} color={C.muted}>
                {result?.policy && !result.policyOffline
                  ? "공식 페이지 조회"
                  : "마지막으로 확인한 정책"}{" "}
                · {policy.checkedAt}
              </Txt>
            </>
          ) : (
            warranty?.state === "estimated" && (
              <Txt>
                예상 보증 만료일 {warranty.expiry} · 정책 확인{" "}
                {warranty.checkedAt}
              </Txt>
            )
          )}
          {result?.policyOffline && (
            <Txt size={14}>
              제조사 페이지에 연결하지 못해 기존 확인값을 표시해요.
            </Txt>
          )}
          {warrantyUrl && (
            <Source
              label="공식 보증 조건 확인"
              url={warrantyUrl}
              notify={notify}
            />
          )}
          {serviceUrl ? (
            <ServiceLink
              label={supportInfo.serviceLabel || base.centerLabel}
              url={serviceUrl}
              notify={notify}
            />
          ) : (
            <Txt>
              이 모델의 공식 A/S 접수처를 아직 확인하지 못했어요. 보증서에서
              제조사나 국내 유통사를 확인해 주세요.
            </Txt>
          )}
        </>
      ) : !item ? (
        <>
          <Txt>
            기기에 적힌 모델명을 추가하면 같은 제품의 가격과 호환 부품을 조회할
            수 있어요.
          </Txt>
          <Button small variant="secondary" onPress={onModel}>
            조회할 모델명 입력
          </Button>
        </>
      ) : (
        <>
          {market && (
            <View style={{ gap: 4 }}>
              {market.status === "unconfigured" ? (
                <Txt size={15}>해외 가격 공급처가 연결되지 않았어요. 아래 국내 출처에서 직접 확인할 수 있어요.</Txt>
              ) : market.status === "unavailable" ? (
                <Txt size={15}>해외 판매처 가격을 이번에 갱신하지 못했어요.</Txt>
              ) : !market.offers.length ? (
                <Txt size={15}>{market.provider === "era" ? "ERA 캐나다에서" : "조회한 해외 판매처에서"} 조건에 맞는 매물을 찾지 못했어요.</Txt>
              ) : null}
              {market.provider === "era" && market.primaryStatus && (
                <Txt size={14} color={C.muted}>{market.primaryStatus === "unconfigured" ? "추가 공급처 eBay는 연결되지 않았어요." : "추가 공급처 eBay의 응답을 받지 못했어요."}</Txt>
              )}
              {attempted && <Txt size={14} color={C.muted}>해외 조회 시각 {attempted} (한국시간)</Txt>}
              {market.status !== "ok" && !!market.offers.length && (
                <Txt size={14}>아래 매물은 마지막으로 조회에 성공했을 때의 가격이에요.</Txt>
              )}
            </View>
          )}
          {section === "used" ? (
            <>
              <Source
                label="중고나라에서 국내 매물 확인"
                url={
                  "https://web.joongna.com/search/" +
                  encodeURIComponent(item.model)
                }
                notify={notify}
              />
              <Source
                label="네이버에서 같은 모델의 국내 중고 가격 검색"
                url={"https://search.naver.com/search.naver?query=" + encodeURIComponent(domesticSearchQuery(item, "used"))}
                notify={notify}
              />
              <Txt size={14} color={C.muted}>검색 결과에서 모델·구성·작동 상태와 거래 여부를 확인한 뒤 참고가격으로 등록해 주세요.</Txt>
              {!!result?.domestic.refurbished?.length && (
                <>
                  <Txt weight="700">국내 제조사 리퍼 판매가</Txt>
                  <Offers rows={result.domestic.refurbished} notify={notify} />
                </>
              )}
            </>
          ) : (
            <>
              <Txt weight="700">
                {section === "parts"
                  ? "모델에 맞는 부품"
                  : "같은 용도의 대체 제품"}
              </Txt>
              <Offers
                rows={[...(result?.domestic[section] || []), ...local[section]]}
                notify={notify}
              />
              {!busy &&
                !result?.domestic[section]?.length &&
                !local[section].length && (
                  <Txt size={15}>
                    국내 공식 판매처에서 확인한{" "}
                    {section === "parts" ? "부품 가격" : "대체 제품"}이 아직
                    없어요.
                  </Txt>
                )}
              {section === "parts" && supportInfo.partsUrl && (
                <Source
                  label="제조사 부품 확인"
                  url={supportInfo.partsUrl}
                  notify={notify}
                />
              )}
              <Source
                label={section === "parts" ? "네이버에서 모델명으로 부품 검색" : "네이버에서 대체 제품 검색"}
                url={"https://search.naver.com/search.naver?query=" + encodeURIComponent(
                  domesticSearchQuery(item, section),
                )}
                notify={notify}
              />
              <Txt size={14} color={C.muted}>{section === "parts" ? "검색 결과의 호환 모델번호·부품 종류와 배송비를 판매처에서 확인해 주세요." : "검색 결과에서 용도·연결 방식·규격·예산을 비교해 주세요. 호환이나 적합성을 보장하지 않아요."}</Txt>
            </>
          )}
          {result?.storeOffline && (
            <Txt size={14}>
              {result.domestic.unavailableSources?.join(" · ") || "국내 판매처"}
              의 재고와 가격을 이번에 갱신하지 못했어요.
            </Txt>
          )}
          {!!market?.offers.length && (
            <>
              <Txt weight="700">
                {section === "used"
                  ? "해외 중고 매물의 판매 희망가"
                  : section === "parts"
                    ? "해외 판매처의 부품 가격"
                    : "해외 판매처의 대체 제품"}
              </Txt>
              {section === "used" && !!oneMarket && amounts.length > 1 && (
                <Txt>
                  {market.offers[0].source} 게시 매물 {amounts.length}건 ·{" "}
                  {Math.min(...amounts).toLocaleString("ko-KR")}~
                  {Math.max(...amounts).toLocaleString("ko-KR")}{" "}
                  {market.offers[0].currency}
                </Txt>
              )}
              {market.offers.map((offer) => (
                <View key={offer.url} style={{ gap: 3 }}>
                  <Source label={offer.title} url={offer.url} notify={notify} />
                  <Txt>
                    {offer.price.toLocaleString("ko-KR")} {offer.currency} ·{" "}
                    {offer.source}
                  </Txt>
                </View>
              ))}
              <Txt size={14} color={C.muted}>
                조회 {market.fetchedAt?.slice(0, 10)} · 표시 통화 기준이며 배송
                가능 지역과 배송비는 판매처에서 확인해 주세요.
              </Txt>
            </>
          )}
        </>
      )}
      {item && (
        <Button
          small
          variant="secondary"
          disabled={busy}
          onPress={() => action.current(true)}
        >
          {busy ? "가격·보증 조회 중…" : "가격·보증 다시 조회"}
        </Button>
      )}
    </View>
  );
}
