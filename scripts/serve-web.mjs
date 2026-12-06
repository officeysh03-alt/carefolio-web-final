import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "dist");
const port = Number(process.env.PORT ?? 8082);
// Exercise the same Request/Response handlers as the deployed site.
const functions = new Map([
  ["market-lookup", () => import("../netlify/functions/market-lookup.mjs")],
  ["warranty-policy", () => import("../netlify/functions/warranty-policy.mjs")],
  ["keychron-refurb", () => import("../netlify/functions/keychron-refurb.mjs")],
]);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};
await readFile(path.join(root, "index.html"));
http
  .createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      if (pathname.startsWith("/.netlify/functions/")) {
        const handler = functions.get(pathname.slice("/.netlify/functions/".length));
        if (!handler) { res.writeHead(404).end(); return; }
        if (req.method !== "GET") { res.writeHead(405, { Allow: "GET" }).end(); return; }
        const response = await (await handler()).default(new Request(new URL(req.url, "http://localhost")));
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      const file = path.resolve(
        root,
        `.${pathname === "/" ? "/index.html" : pathname}`,
      );
      if (!file.startsWith(root + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      const content = await readFile(file);
      res
        .writeHead(200, {
          "Content-Type":
            types[path.extname(file)] ?? "application/octet-stream",
          "Cache-Control": "no-store",
        })
        .end(req.method === "HEAD" ? undefined : content);
    } catch {
      res.writeHead(404).end();
    }
  })
  .listen(port, "127.0.0.1", () => {
    console.log(`Carefolio web: http://127.0.0.1:${port}`);
  });
