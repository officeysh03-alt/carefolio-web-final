import { getProductSupport } from "../../src/product-support.ts";

// These four Korean product pages publish the model heading and warranty in their specifications.
// If the page structure changes, leave the model unverified rather than parsing a related product.
export function readOfficialWarranty(html, policy) {
  const canonical = html.match(
    /<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i,
  )?.[1];
  const expectedCanonical = policy.source.replace(/\.\d{3}-\d+$/, "");
  const heading = html.match(/<h1\b[^>]*>\s*([^<>]+?)\s*<\/h1>/i)?.[1];
  if (
    canonical !== expectedCanonical ||
    heading?.trim().toLowerCase() !== policy.title.toLowerCase()
  )
    return undefined;
  const fields = [
    ...html.matchAll(
      /specsAndRequirements\s*:\s*\{\s*warranty\s*:\s*"([^"]{1,120})"/g,
    ),
  ];
  if (fields.length !== 1) return undefined;
  const match = fields[0][1].match(/^([1-9]|10)년\s+제한\s+하드웨어\s+보증$/);
  return match ? Number(match[1]) : undefined;
}

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control":
        body.status === "ok" ? "public, max-age=300" : "no-store",
      ...(body.status === "ok"
        ? {
            "Netlify-CDN-Cache-Control": "public, s-maxage=3600",
            "Netlify-Vary": "query=model|brand|category",
          }
        : {}),
      ...(status === 405 ? { Allow: "GET" } : {}),
    },
  });
}

export async function lookupWarranty(request, fetchPage = fetch) {
  if (request.method !== "GET") return json({ status: "unsupported" }, 405);
  const params = new URL(request.url).searchParams;
  const device = {
    brand: params.get("brand") ?? "",
    category: params.get("category") ?? "",
    model: params.get("model") ?? "",
  };
  if (device.model.length > 160) return json({ status: "unsupported" });
  const policy = getProductSupport(device).policy;
  if (!policy) return json({ status: "unsupported" });
  try {
    // Only the fixed URL from the model table is sent. Receipt text and user input stay out of the request.
    const page = await fetchPage(policy.source, {
      headers: { Accept: "text/html", "Accept-Language": "ko-KR,ko;q=0.9" },
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    });
    if (page.ok && page.headers.get("content-type")?.includes("text/html")) {
      const years = readOfficialWarranty(await page.text(), policy);
      if (years)
        return json({
          status: "ok",
          source: policy.source,
          years,
          checkedAt: new Date().toISOString(),
        });
    }
  } catch {
    // Network timeouts are distinct from an unsupported model.
  }
  return json({ status: "unavailable" }, 503);
}

export default function handler(request) {
  return lookupWarranty(request);
}
