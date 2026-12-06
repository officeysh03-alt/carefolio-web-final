// NAVER Financial's purchase receipt prints the product in a wrapping value
// column, without a colon. Keep other formats on their original row boundaries.
export function receiptRows(text: string): string[] {
  const rows = text.split(/\r?\n/).map((row) => row.trim());
  const naver = /NAVER\s*FINANCIAL/i.test(text);
  if (!naver) return rows;

  const product = /^(?:상\s*품\s*명|제\s*품\s*명)(?:\s*[:：]\s*|\s+|$)(.*)$/;
  const field =
    /^(?:회\s*사\s*명|서\s*명|합\s*계|주문\s*(?:날짜|일시|번호)|결제\s*(?:금액|수단|일시)|수량|구매처|판매처|모델명|일련번호)(?=\s|[:：]|$)|^[^:：]{1,20}[:：]|^https?:\/\//i;
  const result: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const start = product.exec(rows[i]);
    if (!start) {
      result.push(rows[i]);
      continue;
    }
    let name = start[1].trim();
    let next = i + 1;
    for (; next < rows.length; next++) {
      const continuation = rows[next];
      if (!continuation) continue;
      if (product.test(continuation) || field.test(continuation)) break;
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
