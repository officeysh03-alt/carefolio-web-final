import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const scripts = [
  "e2e",
  "improvements-e2e",
  "storage-e2e",
  "registration-draft-e2e",
  "phase2-e2e",
  "profile-e2e",
  "reference-prices-e2e",
  "limits-e2e",
  "backup-volumes-e2e",
  "boundaries-e2e",
  "costs-e2e",
  "summary-e2e",
  "csv-e2e",
  "receipts-e2e",
  "pdf-receipt-e2e",
  "evidence-e2e",
  "reference-management-e2e",
  "accessibility-e2e",
  "ocr-recovery-e2e",
  "peripheral-service-e2e",
  "product-research-e2e",
  "resale-estimate-e2e",
  "navigation-e2e",
  "device-navigation-e2e",
];
for (const name of scripts) {
  console.log(`\nBrowser checks: ${name}`);
  const result = spawnSync(
    process.execPath,
    [path.join(root, "scripts", `${name}.mjs`)],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        CAREFOLIO_TEST_URL:
          process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082",
      },
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
