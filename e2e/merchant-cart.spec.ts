import { test, expect } from "@playwright/test";

// Keranjang merchant ditandatangani di browser dan JSON-nya memuat cartMsg dan cartSig.
test("merchant menandatangani keranjang dan membagikan JSON", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Store & bond" }).click();
  await page.getByRole("button", { name: "Create or load ML-DSA key" }).click();
  await expect(page.getByTestId("merchant-key")).toBeVisible();
  await page.getByLabel("Merchant wallet address").fill("0xe1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1");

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

// Daftar order dibaca dari escrow testnet (hanya baca). Merchant uji A8 punya order #1 (shipped) dan #2 (refund).
test("tab Orders mengelompokkan order merchant dari chain", async ({ page }) => {
  test.skip(!process.env.E2E_MERCHANT, "set E2E_MERCHANT ke alamat merchant uji untuk tes chain ini");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Store & bond" }).click();
  await page.getByLabel("Merchant wallet address").fill(process.env.E2E_MERCHANT as string);
  await page.getByRole("navigation", { name: "Merchant sections" }).getByRole("button", { name: "Orders" }).click();
  await page.getByRole("button", { name: "Load my orders" }).click();
  const groups = page.getByTestId("order-groups");
  await expect(groups.getByText("In progress")).toBeVisible({ timeout: 60_000 });
  await expect(groups.getByText("Order #1", { exact: false })).toBeVisible();
});
