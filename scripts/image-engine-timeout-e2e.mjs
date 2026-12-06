import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

// Real CLI processes exercise stalled local HTTP responses. This is a timeout
// regression check, not a measurement of image recognition accuracy.
const root = path.resolve(import.meta.dirname, "..");
const directory = path.join(root, "qa", "image-engine-timeout", randomUUID());
const checks = [];
const timings = [];
const marker = "PRIVATE_TIMEOUT_FIXTURE_MUST_NOT_BE_PRINTED";
await mkdir(directory, { recursive: true });
await writeFile(
  path.join(directory, "image.png"),
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  ),
);
const input = path.join(directory, "input.json");
await writeFile(
  input,
  JSON.stringify({
    version: 1,
    rows: [
      {
        id: "SYNTHETIC-TIMEOUT-001",
        image: "image.png",
        inputMethod: "receipt",
        groundTruth: { purchaseDate: "2026-01-01" },
        groundTruthText: marker,
        sample: true,
      },
    ],
  }),
);

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function runCLI(origin, output) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--experimental-strip-types",
        path.join(root, "scripts", "evaluate-receipt-images.mjs"),
        input,
        output,
        "--include-samples",
      ],
      {
        cwd: root,
        env: { ...process.env, CAREFOLIO_TEST_URL: origin },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "",
      stderr = "";
    const started = Date.now();
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("CLI did not stop within the 45-second test guard."));
    }, 45000);
    child.stdout.on("data", (data) => (stdout += data.toString()));
    child.stderr.on("data", (data) => (stderr += data.toString()));
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, elapsedMs: Date.now() - started });
    });
  });
}
async function checkStall(stage) {
  let observedStall = false;
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    if (request.url === "/metadata.json") {
      response.setHeader("Content-Type", "application/json");
      response.end("{}");
      return;
    }
    if (request.url === "/ocr/tesseract.min.js") {
      response.setHeader("Content-Type", "text/javascript");
      if (stage === "script") {
        observedStall = true;
        response.flushHeaders();
        return;
      }
      response.end(
        "window.Tesseract={createWorker:async()=>{await fetch('/held-language').then(r=>r.text());return {recognize:async()=>({data:{text:'unreachable'}}),terminate:async()=>{}}}};",
      );
      return;
    }
    if (request.url === "/held-language") {
      observedStall = true;
      response.setHeader("Content-Type", "application/octet-stream");
      response.flushHeaders();
      return;
    }
    response.writeHead(404);
    response.end();
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const output = path.join(directory, `${stage}-result.json`);
    const result = await runCLI(origin, output);
    assert.equal(
      observedStall,
      true,
      "The mocked stalled response was not requested.",
    );
    assert.equal(result.code, 1, result.stderr);
    assert.equal(
      await exists(output),
      false,
      "A setup failure must not create metrics.",
    );
    assert.match(result.stderr, /30초/);
    assert.equal((result.stdout + result.stderr).includes(marker), false);
    assert.ok(
      result.elapsedMs >= 28000,
      "The real 30-second setup deadline was not exercised.",
    );
    assert.ok(
      result.elapsedMs < 40000,
      `Cleanup exceeded its bound: ${result.elapsedMs}ms`,
    );
    const name = `${stage === "script" ? "a stalled OCR library response" : "a stalled worker language response"} stops at the setup deadline without metrics or private text`;
    checks.push(name);
    timings.push({ stage, elapsedMs: result.elapsedMs });
    console.log("PASS", name);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
}

const outcomes = await Promise.allSettled([
  checkStall("script"),
  checkStall("worker"),
]);
const errors = outcomes
  .filter((outcome) => outcome.status === "rejected")
  .map((outcome) => String(outcome.reason));
await writeFile(
  path.join(root, "qa", "image-engine-timeout-verification.json"),
  JSON.stringify(
    {
      checks,
      errors,
      timings,
      setupDeadlineMs: 30000,
      cleanupDeadlineMs: 5000,
      researchSmokeOnly: true,
      realReceipts: 0,
      checkedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);
assert.deepEqual(errors, []);
