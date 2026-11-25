import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { stubWallet } from "./wallet-stub";
import { stubAgent } from "./agent-stub";

// Screenshot dan cek layout untuk ui2: tanpa scroll horizontal dan tanpa error konsol.
// Hasil ke docs/screenshots/impl/ui2-*.png (folder ini tidak di-commit).
const OUT = path.join(__dirname, "..", "docs", "screenshots", "impl");
const VIEWS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "1280", width: 1280, height: 720 },
  { name: "390", width: 390, height: 844 },
];

function watch(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

async function noOverflow(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, "scroll horizontal").toBeLessThanOrEqual(0);
}

test.beforeAll(() => fs.mkdirSync(OUT, { recursive: true }));

for (const v of VIEWS) {
  test.describe(`ui2 ${v.name}`, () => {
    test.use({ viewport: { width: v.width, height: v.height } });

    test("login", async ({ page }) => {
      const errors = watch(page);
      await page.goto("/login");
      await expect(page.getByTestId("login-guest")).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: path.join(OUT, `ui2-login-${v.name}.png`), fullPage: true });
      expect(errors).toEqual([]);
    });

    test("buyer chat", async ({ page }) => {
      const errors = watch(page);
      await stubAgent(page);
      await page.goto("/mandate");
      await expect(page.getByLabel("Message to the agent")).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: path.join(OUT, `ui2-buyer-chat-${v.name}.png`), fullPage: true });
      expect(errors).toEqual([]);
    });

    test("merchant dashboard (wallet stub)", async ({ page }) => {
      const errors = watch(page);
      await stubWallet(page);
      await page.goto("/dashboard");
      await expect(page.getByRole("navigation", { name: "Merchant sections" })).toBeVisible({ timeout: 60_000 });
      await noOverflow(page);
      await page.screenshot({ path: path.join(OUT, `ui2-merchant-requests-${v.name}.png`), fullPage: true });
      expect(errors).toEqual([]);
    });

    test("order (no id)", async ({ page }) => {
      const errors = watch(page);
      await page.goto("/order");
      await expect(page.getByRole("heading", { name: "Find your order." })).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: path.join(OUT, `ui2-order-${v.name}.png`), fullPage: true });
      expect(errors).toEqual([]);
    });
  });
}
