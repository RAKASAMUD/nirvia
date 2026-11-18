import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Vektor S2 (salinan): pesan dengan tanda tangan benar = terverifikasi. Pesan yang diubah = tidak terverifikasi, tombol nonaktif.
const vec = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "tests", "fixtures", "s2-vector.json"), "utf8"));
const valid = JSON.stringify({ cartMsg: "0x" + vec.msgHex, cartSig: "0x" + vec.sigHex, merchantPk: "0x" + vec.pubkeyHex });
const flipped = vec.msgHex.slice(0, -2) + (vec.msgHex.slice(-2) === "00" ? "01" : "00");
const tampered = JSON.stringify({ cartMsg: "0x" + flipped, cartSig: "0x" + vec.sigHex, merchantPk: "0x" + vec.pubkeyHex });

const DRAFT = {
  chainId: 9800,
  maxTotal: "3000000",
  maxUnitPrice: "3000000",
  quantity: 1,
  merchantAllowlist: ["0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"],
  requiredAttributes: { size: "M" },
  deliverBy: 1795000000,
  expiry: 1794990000,
  nonce: "0x" + "cd".repeat(32),
};

// Kotak penawaran ada di langkah 5, dan langkah itu baru terbuka setelah mandat ditandatangani. Jadi tes lewat alur wizard dulu.
async function reachOffer(page: Page) {
  await page.route("**/api/agent/parse", (route) => route.fulfill({ json: { draft: DRAFT } }));
  await page.goto("/mandate");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByTestId("key-status")).toContainText("Key saved", { timeout: 60_000 });
  await page.getByRole("textbox", { name: "Shopping request" }).fill("Beli kaos ukuran M");
  await page.getByRole("button", { name: "Translate" }).click();
  await expect(page.getByTestId("draft")).toBeVisible();
  await page.getByLabel("Buyer wallet address").fill("0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0");
  await page.getByRole("button", { name: "Sign mandate" }).click();
  await expect(page.getByTestId("signature-status")).toContainText("Signed");
  await page.locator("details", { has: page.getByLabel("Merchant offer JSON") }).locator("summary").click();
}

test("pesan dengan tanda tangan salah: tidak terverifikasi dan tombol terima nonaktif", async ({ page }) => {
  await reachOffer(page);
  await page.getByLabel("Merchant offer JSON").fill(tampered);
  await expect(page.getByTestId("message-badge")).toContainText("Not verified");
  await expect(page.getByRole("button", { name: "Accept offer" })).toBeDisabled();
});

test("pesan asli: terverifikasi", async ({ page }) => {
  await reachOffer(page);
  await page.getByLabel("Merchant offer JSON").fill(valid);
  await expect(page.getByTestId("message-badge")).toContainText("Verified");
});
