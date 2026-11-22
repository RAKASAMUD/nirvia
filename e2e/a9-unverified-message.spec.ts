import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { stubAgent } from "./agent-stub";

// Vektor S2 (salinan): pesan dengan tanda tangan benar = terverifikasi. Pesan yang diubah = tidak terverifikasi, tombol nonaktif.
const vec = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "tests", "fixtures", "s2-vector.json"), "utf8"));
const valid = JSON.stringify({ cartMsg: "0x" + vec.msgHex, cartSig: "0x" + vec.sigHex, merchantPk: "0x" + vec.pubkeyHex });
const flipped = vec.msgHex.slice(0, -2) + (vec.msgHex.slice(-2) === "00" ? "01" : "00");
const tampered = JSON.stringify({ cartMsg: "0x" + flipped, cartSig: "0x" + vec.sigHex, merchantPk: "0x" + vec.pubkeyHex });

// Kotak penawaran ada di kartu permintaan keranjang, dan kartu itu baru muncul setelah mandat ditandatangani dan produk dipilih.
async function reachOffer(page: Page) {
  await stubAgent(page);
  await page.goto("/mandate");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByTestId("key-status")).toContainText("Key saved", { timeout: 60_000 });
  await page.getByLabel("Message to the agent").fill("Beli kaos ukuran M");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("draft")).toBeVisible();
  await page.getByLabel("Buyer wallet address").fill("0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0");
  await page.getByRole("button", { name: "Sign mandate" }).click();
  await expect(page.getByTestId("signature-status")).toContainText("Signed");
  await expect(page.getByTestId("cart-request-card")).toBeVisible({ timeout: 30_000 });
  await page.locator("details", { has: page.getByLabel("Merchant offer JSON") }).locator("summary").click();
}

test("pesan dengan tanda tangan salah: tidak terverifikasi dan tombol terima nonaktif", async ({ page }) => {
  await reachOffer(page);
  await page.getByLabel("Merchant offer JSON").fill(tampered);
  await expect(page.getByTestId("message-badge")).toContainText("Not verified");
  await expect(page.getByRole("button", { name: "Accept offer" })).toBeDisabled();
});

// Vektor S2 ditandatangani dengan benar, tetapi isinya bukan keranjang ter-encode: tanda tangan cocok, pesan tidak terbaca.
// Badge harus menyebut isi pesan, bukan tanda tangan. Keranjang yang benar-benar terverifikasi diuji di unit test dan merchant-requests.
test("tanda tangan benar tapi isi bukan keranjang: tidak terverifikasi, bukan salah tanda tangan", async ({ page }) => {
  await reachOffer(page);
  await page.getByLabel("Merchant offer JSON").fill(valid);
  await expect(page.getByTestId("message-badge")).toContainText("The cart message could not be read.");
  await expect(page.getByTestId("message-badge")).not.toContainText("signature does not match");
  await expect(page.getByRole("button", { name: "Accept offer" })).toBeDisabled();
});
