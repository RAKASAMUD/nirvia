import { test, expect } from "@playwright/test";

// Keranjang merchant ditandatangani di browser dan JSON-nya memuat cartMsg dan cartSig.
test("merchant menandatangani keranjang dan membagikan JSON", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Buat atau muat kunci ML-DSA" }).click();
  await expect(page.getByTestId("merchant-key")).toBeVisible();

  await page.getByLabel("Alamat wallet merchant").fill("0xe1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1");
  await page.getByLabel("intentHash").fill("0x" + "cd".repeat(32));
  await page.getByRole("button", { name: "Tanda tangani keranjang" }).click();
  await expect(page.getByTestId("cart-status")).toBeVisible();

  await page.getByText("Detail teknis: JSON keranjang").click();
  const json = JSON.parse(await page.getByLabel("JSON keranjang").inputValue());
  expect(json.cartMsg).toMatch(/^0x[0-9a-f]+$/);
  expect(json.cartSig).toMatch(/^0x[0-9a-f]{9000,}$/);
  expect(json.merchantPk).toMatch(/^0x[0-9a-f]{5000,}$/);
});
