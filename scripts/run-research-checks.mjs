import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
for (const name of ["image-evaluation-e2e", "image-engine-timeout-e2e"]) {
  console.log(`\nResearch tool checks: ${name}`);
  const result = spawnSync(
    process.execPath,
    [path.join(root, "scripts", `${name}.mjs`)],
    {
      cwd: root,
      stdio: "inherit",
      windowsHide: true,
      env: process.env,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
