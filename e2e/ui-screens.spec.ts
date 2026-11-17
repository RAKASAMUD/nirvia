import { test, expect, type Page } from "@playwright/test";

// Verifikasi UI: tanpa error konsol, tanpa scroll horizontal, screenshot ke docs/screenshots.
// Data terburuk: nama panjang, angka sangat besar, daftar merchant panjang, nonce panjang.
const SIZES = [
  { name: "390", width: 390, height: 844 },
  { name: "1280", width: 1280, height: 800 },
];
const WORST = {
  chainId: 9800,
  maxTotal: "123456789012345678901234567890",
  maxUnitPrice: "99999999999999999999",
  quantity: 9999,
  merchantAllowlist: Array.from({ length: 6 }, (_, i) => "0x" + (i + 1).toString(16).padStart(2, "0").repeat(20)),
  requiredAttributes: { size: "XXXXXXXXXXXXXXXXXXXXXXXXXXX", warna: "merah-marun-kombinasi-sangat-panjang-sekali" },
  deliverBy: 1795000000,
  expiry: 1794990000,
  nonce: "0x" + "ab".repeat(32),
};

function watch(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

async function noOverflow(page: Page) {
  const r = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(r, "scroll horizontal").toBeLessThanOrEqual(0);
}

for (const s of SIZES) {
  test.describe(`layar ${s.name}px`, () => {
    test.use({ viewport: { width: s.width, height: s.height } });

    test("beranda", async ({ page }) => {
      const errors = watch(page);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: `docs/screenshots/beranda-${s.name}.png`, fullPage: true });
      expect(errors).toEqual([]);
    });

    test("dasbor merchant, data terburuk", async ({ page }) => {
      const errors = watch(page);
      await page.goto("/dashboard");
      await page.getByRole("button", { name: "Buat atau muat kunci ML-DSA" }).click();
      await page.getByLabel("Alamat wallet merchant").fill("0x" + "e1".repeat(20));
      await page.getByLabel("Nama toko").fill("Toko Kerajinan Tangan Nusantara Sejahtera Abadi Sekali Sekali Lagi");
      await page.getByLabel("intentHash").fill("0x" + "cd".repeat(32));
      await page.getByLabel("Total").fill("123456789012345678901234567890");
      await page.getByRole("button", { name: "Tanda tangani keranjang" }).click();
      await expect(page.getByTestId("cart-status")).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: `docs/screenshots/dasbor-${s.name}.png`, fullPage: true });
      expect(errors).toEqual([]);
    });

    test("halaman mandat, draft terburuk", async ({ page }) => {
      const errors = watch(page);
      await page.route("**/api/agent/parse", (route) => route.fulfill({ json: { draft: WORST } }));
      await page.goto("/mandate");
      await page.getByRole("button", { name: "Buat kunci" }).click();
      await expect(page.getByTestId("key-status")).toBeVisible();
      await page.getByRole("textbox", { name: "Perintah belanja" }).fill("Beli sesuatu dengan atribut yang sangat panjang sekali");
      await page.getByRole("button", { name: "Terjemahkan" }).click();
      await expect(page.getByTestId("draft")).toBeVisible();
      await page.getByLabel("Alamat wallet pembeli").fill("0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0");
      await page.getByRole("button", { name: "Tanda tangani mandat" }).click();
      await expect(page.getByTestId("signature-status")).toBeVisible();
      await page.getByLabel("JSON penawaran merchant").fill("{\"cartMsg\":\"0x00\",\"cartSig\":\"0x00\",\"merchantPk\":\"0x00\"}");
      await expect(page.getByTestId("message-badge")).toContainText("Tidak terverifikasi");
      await noOverflow(page);
      await page.screenshot({ path: `docs/screenshots/mandat-${s.name}.png`, fullPage: true });
      expect(errors).toEqual([]);
    });
  });
}
