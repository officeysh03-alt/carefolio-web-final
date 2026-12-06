// Public product pages publish a schema.org/Product with an Offer in KRW.
// Read only the offer on its own product page, without storing customer reviews.
const products = new Map([
  ["b6pro", { id: 666, model: "B6 PRO", titlePrefix: "B6 PRO 4in1" }],
  ["b2pro", { id: 818, model: "B2 PRO", titlePrefix: "B2 PRO 블루투스" }],
  [
    "lemokeyx3",
    { id: 639, model: "Lemokey X3", titlePrefix: "Lemokey X3 블랙" },
  ],
]);

function readOffer(html, product, url) {
  for (const block of html.matchAll(
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    let data;
    try {
      data = JSON.parse(block[1]);
    } catch {
      continue;
    }
    if (data?.["@type"] !== "Product" || typeof data.name !== "string")
      continue;
    if (
      !(data.name.toLowerCase() + " ").startsWith(
        "[리퍼브] 키크론 " + product.titlePrefix.toLowerCase() + " ",
      )
    )
      continue;
    const offer = data.offers;
    if (
      offer?.["@type"] !== "Offer" ||
      offer.priceCurrency !== "KRW" ||
      offer.url !== "https://shop.keychron.kr/shop_view/?idx=" + product.id
    )
      continue;
    if (
      /^https?:\/\/schema\.org\/(OutOfStock|Discontinued|SoldOut)$/.test(
        offer.availability,
      )
    )
      return [];
    if (!/^https?:\/\/schema\.org\/InStock$/.test(offer.availability)) continue;
    const price = Number(offer.price);
    if (!Number.isSafeInteger(price) || price <= 0) continue;
    return [
      {
        title: "키크론 " + product.model + " 인증 리퍼",
        price,
        source: "키크론 한국 공식몰",
        url,
        checkedAt: new Date(Date.now() + 9 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10),
        note: "제조사 리퍼 상품의 표시 가격입니다. 옵션·등급과 배송비는 상세 페이지에서 확인하세요.",
      },
    ];
  }
  throw new Error("공식 상품의 모델·재고·가격을 확인하지 못했어요.");
}

export function makeRefurbHandler(fetcher = fetch) {
  return async (req) => {
    if (req.method !== "GET")
      return new Response(null, { status: 405, headers: { Allow: "GET" } });
    const product = products.get(new URL(req.url).searchParams.get("model"));
    if (!product)
      return Response.json(
        { error: "지원하는 모델을 선택해 주세요." },
        { status: 400 },
      );
    const url = "https://shop.keychron.kr/refurb-keyboard/?idx=" + product.id;
    try {
      const response = await fetcher(url, {
        headers: { Accept: "text/html" },
        redirect: "error",
        signal: AbortSignal.timeout(6500),
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("text/html")
      )
        throw new Error();
      const refurbished = readOffer(await response.text(), product, url);
      return Response.json(
        { refurbished },
        {
          headers: {
            "Cache-Control": "public, max-age=300",
            "Netlify-CDN-Cache-Control": "public, s-maxage=1800",
            "Netlify-Vary": "query=model",
          },
        },
      );
    } catch {
      return Response.json(
        { error: "키크론 공식몰의 가격을 확인하지 못했어요." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

export default makeRefurbHandler();
