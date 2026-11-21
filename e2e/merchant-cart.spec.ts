import { test, expect } from "@playwright/test";
import { stubWallet } from "./wallet-stub";

// Keranjang merchant ditandatangani di browser dan JSON-nya memuat cartMsg dan cartSig.
test("merchant menandatangani keranjang dan membagikan JSON", async ({ page }) => {
  await stubWallet(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Store & bond" }).click();
  await page.getByRole("button", { name: "Create or load ML-DSA key" }).click();
  await expect(page.getByTestId("merchant-key")).toBeVisible();

  await page.getByRole("button", { name: "Sign a cart" }).click();
  await page.getByLabel("intentHash").fill("0x" + "cd".repeat(32));
  await page.getByRole("button", { name: "Sign cart" }).click();
  await expect(page.getByTestId("cart-status")).toBeVisible();

  await page.getByText("Technical details: cart JSON").click();
  const json = JSON.parse(await page.getByLabel("Cart JSON").inputValue());
  expect(json.cartMsg).toMatch(/^0x[0-9a-f]+$/);
  expect(json.cartSig).toMatch(/^0x[0-9a-f]{9000,}$/);
  expect(json.merchantPk).toMatch(/^0x[0-9a-f]{5000,}$/);
});

// Gerbang: tanpa wallet dan tanpa tamu, dashboard terkunci dan tidak menampilkan tab.
test("layar terkunci tanpa wallet", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Merchant dashboard" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Merchant sections" })).toHaveCount(0);
  await expect(page.getByLabel("Merchant wallet address")).toHaveCount(0);
  expect(errors).toEqual([]);
});

// Mode tamu: tanpa wallet, data merchant demo dibaca dari chain; aksi tulis dinonaktifkan.
test("mode tamu read only: aksi tulis nonaktif", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByTestId("guest-banner")).toContainText("Guest view - read only");
  await expect(page.getByRole("navigation", { name: "Merchant sections" }).getByRole("button", { name: "Orders" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: "Sign a cart" }).click();
  await expect(page.getByRole("button", { name: "Sign cart" })).toBeDisabled();
  await page.getByRole("button", { name: "Store & bond" }).click();
  await expect(page.getByRole("button", { name: "Create or load ML-DSA key" })).toBeDisabled();
});

// Daftar order dibaca dari escrow testnet (hanya baca). Set E2E_MERCHANT ke merchant uji yang punya order.
test("tab Orders mengelompokkan order merchant dari chain", async ({ page }) => {
  test.skip(!process.env.E2E_MERCHANT, "set E2E_MERCHANT ke alamat merchant uji untuk tes chain ini");
  await stubWallet(page, process.env.E2E_MERCHANT as string);
  await page.goto("/dashboard");
  await page.getByRole("navigation", { name: "Merchant sections" }).getByRole("button", { name: "Orders" }).click();
  await page.getByRole("button", { name: "Load my orders" }).click();
  const groups = page.getByTestId("order-groups");
  await expect(groups.getByText("In progress")).toBeVisible({ timeout: 60_000 });
  await expect(groups.getByText("Order #1", { exact: false })).toBeVisible();
});

