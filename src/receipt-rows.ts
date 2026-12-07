const bareProductLabel =
  /^(?:상\s*품(?:\s*명)?|제\s*품(?:\s*명)?|품\s*명|product(?:\s*name)?)\s*[:：]?$/i;

// Copied orders can put a field on its own line, with or without a colon.
// Read only one value and leave the following field for its own parser.
const fieldStart =
  /^(?:상품명|제품명|품명|모델\s*(?:명|번호)?|일련\s*번호|시리얼(?:\s*번호)?|제조사|브랜드|주문\s*(?:일(?:자|시)?|날짜|번호|금액|자|내역)|(?:구매|결제|배송|거래)\s*(?:일(?:자|시)?|날짜|금액|수단|정보|번호|처)|구매자|판매(?:자|처)|상호(?:명)?|회사명|서명|수량|단가|금액|총액|합계|카드\s*(?:번호|사)|승인\s*번호|사업자\s*(?:등록\s*)?번호|(?:휴대\s*)?전화(?:\s*번호)?|연락처|주소|배송지|받는\s*(?:사람|분)|수령인|고객\s*(?:명|번호)|회원\s*(?:명|번호)|이메일|결제통화|배송비|할인금액|결제내역)(?=\s|[:：]|$)|^(?:model(?:\s*(?:name|number|no\.?))?|serial(?:\s*(?:number|no\.?))?|s\/n|brand|manufacturer|store|quantity|qty|subtotal|total|price|amount paid|order (?:date|number)|product(?:\s*name)?)(?=\s|[:：]|$)/i;
const otherLabel = /^[^:：]{1,48}[:：]/;
function canBeName(row: string) {
  return /\p{L}/u.test(row) &&
    !bareProductLabel.test(row) && !fieldStart.test(row) && !otherLabel.test(row) &&
    !/(?:https?:\/\/|\S@\S)|^[₩$€]|^[\d,.\s-]+(?:원|krw|usd|개)$|^\d{4}\s*년\s*\d{1,2}\s*월/i.test(row);
}

export function receiptRows(text: string): string[] {
  const raw = text.split(/\r\n?|\n/).map((row) => row.trim()).filter(Boolean);
  const rows: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (!bareProductLabel.test(raw[i])) {
      rows.push(raw[i]);
      continue;
    }
    const next = raw[i + 1] ?? "";
    rows.push("상품명: " + (canBeName(next) ? raw[++i] : ""));
  }
  // NAVER Financial PDFs can wrap a single value over several lines.
  // This wider continuation rule needs the known layout and an end marker.
  const naver = /NAVER\s*FINANCIAL/i.test(text);
  if (!naver) return rows;

  const product = /^(?:상\s*품\s*명|제\s*품\s*명)(?:\s*[:：]\s*|\s+|$)(.*)$/;
  const field =
    /^(?:회\s*사\s*명|서\s*명|합\s*계|주문\s*(?:날짜|일시|번호)|결제\s*(?:금액|수단|일시)|수량|구매처|판매처|모델명|일련번호)(?=\s|[:：]|$)|^[^:：]{1,20}[:：]|^https?:\/\//i;
  const result: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const start = product.exec(rows[i]);
    if (!start || !start[1].trim()) {
      result.push(rows[i]);
      continue;
    }
    let name = start[1].trim();
    let next = i + 1;
    for (; next < rows.length; next++) {
      const continuation = rows[next];
      if (!continuation) continue;
      if (product.test(continuation) || field.test(continuation) || fieldStart.test(continuation)) break;
      // Korean wraps at syllables. A lone syllable at the right edge is
      // commonly the first syllable of the word continuing on the next line.
      const joinsFragment =
        /\s[가-힣]$/.test(name) && /^[가-힣]/.test(continuation);
      name += (name && !joinsFragment ? " " : "") + continuation;
    }
    // A recognized following row confirms the end of the value column. Never
    // sweep arbitrary footer text into the product on an incomplete receipt.
    if (next < rows.length) i = next - 1;
    else name = start[1].trim();
    result.push("상품명: " + name.replace(/[ \t]+/g, " "));
  }
  return result;
}
