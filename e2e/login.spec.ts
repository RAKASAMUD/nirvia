import { test, expect } from "@playwright/test";
import { stubWallet } from "./wallet-stub";

test.describe("/login", () => {
  test("tampil tiga pilihan masuk", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
    await expect(page.getByTestId("login-metamask")).toBeVisible();
    await expect(page.getByTestId("login-other")).toBeVisible();
    await expect(page.getByTestId("login-guest")).toBeVisible();
  });

  test("dashboard tanpa sesi diarahkan ke /login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("tamu masuk ke dashboard read-only", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("login-guest").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId("guest-banner")).toBeVisible();
    // Sesi tamu bertahan saat reload di tab yang sama.
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("wallet (stub) menyambung lalu masuk ke dashboard", async ({ page }) => {
    await stubWallet(page);
    await page.goto("/login");
    await page.getByTestId("login-metamask").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId("guest-banner")).toHaveCount(0);
  });
});
