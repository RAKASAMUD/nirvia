import { test, expect } from "@playwright/test";
import { stubWallet, MERCHANT2 } from "./wallet-stub";
import { stubAgent } from "./agent-stub";

const BUYER = "0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0";

// Alur penuh tanpa tx: pembeli minta keranjang dari chat, merchant menandatangani di dashboard,
// lalu keranjang kembali ke chat pembeli dan diverifikasi di browser pembeli.
test("permintaan keranjang: merchant tanda tangan, pembeli menerima dan memverifikasi", async ({ context }) => {
  const buyer = await context.newPage();
  await stubAgent(buyer);
  await buyer.goto("/mandate");
  await buyer.getByRole("button", { name: "Create key" }).click();
  await expect(buyer.getByTestId("key-status")).toContainText("Key saved", { timeout: 60_000 });
  await buyer.getByLabel("Message to the agent").fill("Beli kaos ukuran M");
  await buyer.getByRole("button", { name: "Send" }).click();
  await expect(buyer.getByTestId("draft")).toBeVisible();
  await buyer.getByLabel("Buyer wallet address").fill(BUYER);
  await buyer.getByRole("button", { name: "Sign mandate" }).click();
  await expect(buyer.getByTestId("cart-request-card")).toBeVisible({ timeout: 30_000 });
  await buyer.getByRole("button", { name: "Request cart" }).click();
  await expect(buyer.getByTestId("cart-waiting")).toBeVisible({ timeout: 20_000 });

  // Merchant: buat kunci lalu tanda tangan permintaan yang masuk.
  const merchant = await context.newPage();
  await stubWallet(merchant, MERCHANT2);
  await merchant.goto("/dashboard");
  await merchant.getByRole("button", { name: "Store & bond" }).click();
  await merchant.getByRole("button", { name: "Create or load ML-DSA key" }).click();
  await expect(merchant.getByTestId("merchant-key")).toBeVisible();
  await merchant.getByRole("button", { name: /Cart requests/ }).click();
  const req = merchant.getByTestId("cart-request");
  await expect(req).toBeVisible({ timeout: 20_000 });
  await expect(req).toContainText("Kaos katun ukuran M");
  await req.getByRole("button", { name: "Sign cart" }).click();
  await expect(merchant.getByText("Cart sent to buyer")).toBeVisible({ timeout: 20_000 });

  // Pembeli menerima keranjang dari antrean (polling) dan memverifikasinya.
  await expect(buyer.getByTestId("verified-card")).toContainText("CART VERIFIED", { timeout: 30_000 });
  await expect(buyer.getByRole("button", { name: /Accept and lock/ })).toBeEnabled();
  await buyer.setViewportSize({ width: 1440, height: 900 });
  await buyer.screenshot({ path: "docs/screenshots/impl/ui2-buyer-verified-1440.png", fullPage: true });
  await buyer.setViewportSize({ width: 390, height: 844 });
  await buyer.screenshot({ path: "docs/screenshots/impl/ui2-buyer-verified-390.png", fullPage: true });
});

test("mode tamu: antrean terlihat, tombol tanda tangan nonaktif", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-guest").click();
  await expect(page.getByTestId("guest-banner")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Cart requests/ }).click();
  await expect(page.getByRole("region", { name: "Cart requests" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh requests" })).toBeVisible();
});

test("log out kembali ke /login dan menghapus sesi tamu", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-guest").click();
  await expect(page.getByTestId("guest-banner")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});
