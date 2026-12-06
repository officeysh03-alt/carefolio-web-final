import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

export async function launchBrowser() {
  const installedChrome =
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Google", "Chrome", "Application", "chrome.exe");
  const executablePath =
    process.env.CAREFOLIO_CHROME ??
    (process.platform === "win32" && installedChrome && existsSync(installedChrome)
      ? installedChrome
      : undefined);
  return chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
}

// A background card can render before a closing dialog's history.back() completes.
export async function waitForPanelClose(page) {
  await page.waitForFunction(
    () =>
      !window.history.state?.carefolio?.panel &&
      !document.querySelector('[aria-modal="true"]'),
  );
}
