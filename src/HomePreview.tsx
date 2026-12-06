import React, { useState } from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import { money } from "./domain";
import { homePreview } from "./home-preview";
import { Button, C, Icon, Row, Txt, font } from "./ui";

const sections = [
  { id: "price", label: "가격 예시 보기", icon: "compare" },
  { id: "warranty", label: "보증 예시 보기", icon: "shield" },
  { id: "service", label: "A/S 안내 보기", icon: "support" },
] as const;
type Section = (typeof sections)[number]["id"];

function SourceLink({
  url,
  label,
  notify,
}: {
  url: string;
  label: string;
  notify: (message: string) => void;
}) {
  if (Platform.OS === "web") {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        style={{
          color: C.blue,
          fontFamily: font,
          fontSize: 15,
          lineHeight: 1.7,
          fontWeight: 600,
          overflowWrap: "anywhere",
        }}
      >
        {label} ↗
      </a>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() =>
        Linking.openURL(url).catch(() =>
          notify("공식 페이지를 열 수 없어요. 연결을 확인해 주세요."),
        )
      }
    >
      <Txt size={15} color={C.blue} weight="600">
        {label} ↗
      </Txt>
    </Pressable>
  );
}

export function HomePreview({ notify }: { notify: (message: string) => void }) {
  const [section, setSection] = useState<Section>();
  const [repairWon, setRepairWon] = useState(30000);
  const {
    keyboard,
    purchaseDate,
    normalPriceWon,
    resale,
    earbuds,
    part,
    serviceUrl,
    policy,
    expiry,
  } = homePreview(repairWon);
  const amounts = {
    price: part ? `이어팁 ${money(part.price)}원` : "부품 참고가 확인",
    warranty: policy ? `키보드 보증 ${policy.years}년` : "보증 기준 확인",
    service: "로지텍 공식 센터",
  };
  return (
    <View
      style={{
        borderRadius: 16,
        borderColor: C.line,
        borderWidth: 1,
        backgroundColor: C.white,
        padding: 16,
        gap: 12,
      }}
    >
      <View style={{ gap: 2 }}>
        <Txt size={20} weight="700" accessibilityRole="header">
          가격·보증·A/S 미리보기
        </Txt>
        <Txt size={15} color={C.muted}>
          기기를 등록하기 전에 예시를 눌러보세요. 내 기기 목록에는 저장되지
          않아요.
        </Txt>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {sections.map(({ id, label, icon }) => {
          const open = section === id;
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ expanded: open }}
              aria-expanded={open}
              onPress={() => setSection(open ? undefined : id)}
              style={({ pressed }) => ({
                flexGrow: 1,
                flexBasis: 120,
                minWidth: 108,
                paddingHorizontal: 12,
                paddingVertical: 9,
                backgroundColor: open || pressed ? C.softBlue : C.bg,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: open ? C.blue : C.line,
                gap: 2,
              })}
            >
              <Row style={{ gap: 6 }}>
                <Icon name={icon} size={15} color={C.blue} />
                <Txt size={14} color={C.blue} weight="600">
                  {label}
                </Txt>
              </Row>
              <Txt size={16} weight="700">
                {amounts[id]}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {section === "price" && (
        <View style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Txt weight="700">{earbuds} · 부품 참고가</Txt>
            {part ? (
              <>
                <Txt>
                  {part.title} · {money(part.price)}원
                </Txt>
                <Txt size={15} color={C.muted}>
                  {part.source} · 가격 확인 {part.checkedAt}. 현재 가격은 공식
                  판매처에서 확인하세요.
                </Txt>
                <SourceLink
                  url={part.url}
                  label="Apple Store에서 이어팁 가격 확인"
                  notify={notify}
                />
              </>
            ) : (
              <Txt size={15}>
                이 모델에 맞는 부품 참고가를 아직 확인하지 못했어요.
              </Txt>
            )}
          </View>
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: C.line,
              paddingTop: 10,
              gap: 5,
            }}
          >
            <Txt weight="700">{keyboard} · 가상 중고 판매가 계산</Txt>
            <Txt size={15}>
              같은 모델의 정상 작동품을 {money(normalPriceWon)}원으로
              가정했어요. 키가 두 번 입력되는 하자의 수리 견적을 바꿔보세요.
            </Txt>
            <Row style={{ flexWrap: "wrap" }}>
              {[30000, 50000].map((value) => (
                <Button
                  key={value}
                  small
                  variant={repairWon === value ? "primary" : "secondary"}
                  onPress={() => setRepairWon(value)}
                >
                  수리 견적 {value / 10000}만 원
                </Button>
              ))}
            </Row>
            {resale.status === "ready" && (
              <Txt accessibilityLiveRegion="polite" weight="700">
                예시 추천 판매가 {money(resale.suggested)}원
              </Txt>
            )}
            <Txt size={14} color={C.muted}>
              비교가와 견적은 계산 시연용 가상 금액이에요. 실제 거래가나
              서비스센터 견적을 뜻하지 않아요.
            </Txt>
          </View>
        </View>
      )}
      {section === "warranty" && (
        <View style={{ gap: 5 }}>
          <Txt weight="700">{keyboard} · 국내 신품 보증 예시</Txt>
          {policy && expiry ? (
            <>
              <Txt>
                가상 구매일 {purchaseDate} · 제한 보증 {policy.years}년
              </Txt>
              <Txt weight="700">예상 보증 만료일 {expiry}</Txt>
              <Txt size={15} color={C.muted}>
                로지텍 한국 제품 사양 · 정책 확인 {policy.checkedAt}. 실제 적용
                여부는 구매 증빙과 보증 조건에 따라 달라요.
              </Txt>
              <SourceLink
                label="로지텍 공식 보증 조건 보기"
                url={policy.source}
                notify={notify}
              />
            </>
          ) : (
            <Txt>모델별 공식 보증 정책을 확인할 수 없어요.</Txt>
          )}
        </View>
      )}
      {section === "service" && (
        <View style={{ gap: 5 }}>
          <Txt weight="700">{keyboard} · 공식 A/S</Txt>
          <Txt size={15}>
            접수 전에 로지텍 한국 지원 페이지에서 내방센터 위치와 운영 안내를
            확인하세요.
          </Txt>
          {serviceUrl && (
            <SourceLink
              label="로지텍 공식 A/S 센터 열기"
              url={serviceUrl}
              notify={notify}
            />
          )}
        </View>
      )}
    </View>
  );
}
