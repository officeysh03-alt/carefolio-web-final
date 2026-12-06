import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { evaluateReceipts } from "../src/receipt-evaluation.ts";

const args = process.argv.slice(2);
const includeSamples = args.includes("--include-samples");
const files = args.filter((arg) => arg !== "--include-samples");
try {
  if (files.length !== 2 || files.some((arg) => arg.startsWith("--")))
    throw new Error(
      "사용법: node --experimental-strip-types scripts/evaluate-receipts.mjs 입력.json 결과.json [--include-samples]",
    );
  const [inputPath, outputPath] = files;
  if (path.resolve(inputPath) === path.resolve(outputPath))
    throw new Error(
      "원본 평가 자료를 덮어쓸 수 없습니다. 다른 결과 경로를 지정해 주세요.",
    );
  if ((await stat(inputPath)).size > 10 * 1024 * 1024)
    throw new Error("평가 JSON은 10MB 이하여야 합니다.");
  const manifest = JSON.parse(await readFile(inputPath, "utf8"));
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.rows))
    throw new Error("평가 JSON은 version: 1과 rows 배열이 필요합니다.");
  const summary = evaluateReceipts(manifest.rows, { includeSamples });
  if (!summary.includedRows || (!includeSamples && !summary.realRows))
    throw new Error(
      "실물 자료로 수집한 평가 행이 없습니다. sample: true인 합성 예시는 기본 평가에서 제외됩니다. 아직 실측 결과를 생성하지 않았습니다.",
    );
  if (!summary.annotatedRows && !summary.cer.transcriptionRows)
    throw new Error(
      "평가할 정답 주석이나 수기 전사 원문이 없습니다. 실측 결과를 생성하지 않았습니다.",
    );
  await writeFile(
    outputPath,
    JSON.stringify(
      { ...summary, evaluatedAt: new Date().toISOString() },
      null,
      2,
    ),
    { flag: "wx" },
  );
  console.log(
    `제공된 인식 텍스트와 필드 추출 평가를 ${outputPath}에 저장했습니다. 이미지 OCR은 실행하지 않았습니다.${includeSamples ? " 합성 예시 포함 모드입니다." : ""}`,
  );
} catch (error) {
  console.error(
    error instanceof SyntaxError
      ? "평가 JSON 형식이 올바르지 않습니다. 원문 내용은 출력하지 않았습니다."
      : error instanceof Error
        ? error.message
        : "평가를 완료하지 못했습니다.",
  );
  process.exitCode = 1;
}
