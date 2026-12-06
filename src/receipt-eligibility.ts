import { normalizeIntake, type NormalizedIntake } from "./intake.ts";

// A product name can mention the software bundled with a device. Leave those
// receipts (and unfamiliar products) on the existing review path.
const hardwareNames = [
  /키보드|마우스|헤드[셋폰]|이어폰|컨트롤러|(?:MIDI|미디)\s*패드|오디오\s*인터페이스|신디사이저|스피커|마이크(?!로)/i,
  /스마트폰|휴대폰|스마트워치|노트북|태블릿|컴퓨터|모니터|프린터|스캐너|카메라|게임기|아이폰|아이패드|갤럭시|맥북/,
  /리더기|그라인더|분쇄기|머신|메이커|재봉틀|단말기|플레이어|드라이브|메모리|센서|충전기|케이블|어댑터|배터리|개발\s*보드/,
  /\b(?:keyboard|mouse|headset|headphones|controller|interface|synthesizer|speaker|laptop|desktop|pc|tablet|monitor|printer|reader|console|camera|charger|adapter|iphone|ipad|macbook|galaxy|ssd)\b/i,
];
const bundled =
  /포함|증정|동봉|번들|사은품|제공|\+|\b(?:with|includes?|bundle)\b/i;
const digital =
  /소프트웨어|라이[선센]스|사용권|구독권|플러그인|전자책|다운로드판|디지털\s*(?:콘텐츠|코드|이용권)|\b(?:software|licen[cs]e|e-?book|subscription|download\s+code|plug-?in|daw)\b|\bFL\s*Studio\b/i;
const voucher =
  /상품권|기프트\s*카드|기프티콘|교환권|이용권|수강권|관람권|영화권|입장권|\b(?:gift\s*card|voucher|admission\s+ticket)\b/i;
const ordinaryGoods =
  /아메리카노|카페\s*라[떼테]|삼각김밥|생수\s*\d+\s*(?:ml|l|병)|티셔츠|운동화|종이책|문제집/i;
// "키보드용 소프트웨어" describes a software purchase; "키보드 + 소프트웨어"
// can describe a hardware purchase. Bare combinations stay open for review.
const softwareForDevice =
  /(?:전용|용|호환|매핑|설정|보정)\s*(?:소프트웨어|라이[선센]스|플러그인|사용권|전자책)|(?:소프트웨어|플러그인|\bsoftware|\blicen[cs]e)\s+(?:for|전용)\s/i;

/** A non-device reason or the parser's original input-validation message. */
export function nonDeviceReceiptReason(
  source: string | NormalizedIntake,
): string | undefined {
  let intake: NormalizedIntake;
  try {
    intake =
      typeof source === "string" ? normalizeIntake(source, "receipt") : source;
  } catch (error) {
    return error instanceof Error
      ? error.message
      : "영수증 원문을 확인해 주세요.";
  }
  if (intake.method !== "receipt" && intake.method !== "order") return;
  return nonDeviceProductReason(intake.fields.name);
}

export function nonDeviceProductReason(name?: string): string | undefined {
  if (!name) return;
  if (
    hardwareNames.some((pattern) => pattern.test(name)) &&
    (bundled.test(name) || !softwareForDevice.test(name))
  )
    return;
  // Only classify the primary item. A bonus listed with an unfamiliar hardware
  // model should never be the reason for rejecting the receipt.
  const primary = name
    .replace(/\([^()]*\)/g, (match) => (bundled.test(match) ? "" : match))
    .split(/\s+(?:\+|증정품|사은품|with|includes?)\s+/i, 1)[0];
  const kind = digital.test(primary)
    ? "소프트웨어·디지털 콘텐츠"
    : voucher.test(primary)
      ? "이용권·상품권"
      : ordinaryGoods.test(primary)
        ? "일반 소비재"
        : undefined;
  if (kind)
    return `상품명이 ${kind}에 해당해요. 전자기기 구매 영수증을 선택해 주세요.`;
}
