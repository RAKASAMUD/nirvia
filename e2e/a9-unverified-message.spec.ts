import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Vektor S2 (salinan): pesan dengan tanda tangan benar = terverifikasi. Pesan yang diubah = tidak terverifikasi, tombol nonaktif.
const vec = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "tests", "fixtures", "s2-vector.json"), "utf8"));
const valid = JSON.stringify({ cartMsg: "0x" + vec.msgHex, cartSig: "0x" + vec.sigHex, merchantPk: "0x" + vec.pubkeyHex });
const flipped = vec.msgHex.slice(0, -2) + (vec.msgHex.slice(-2) === "00" ? "01" : "00");
const tampered = JSON.stringify({ cartMsg: "0x" + flipped, cartSig: "0x" + vec.sigHex, merchantPk: "0x" + vec.pubkeyHex });

test("pesan dengan tanda tangan salah: tidak terverifikasi dan tombol terima nonaktif", async ({ page }) => {
  await page.goto("/mandate");
  await page.getByText("Detail teknis: JSON penawaran").click();
  const box = page.getByLabel("JSON penawaran merchant");
  await box.fill(tampered);
  await expect(page.getByTestId("message-badge")).toContainText("Tidak terverifikasi");
  await expect(page.getByRole("button", { name: "Terima penawaran" })).toBeDisabled();
});

test("pesan asli: terverifikasi", async ({ page }) => {
  await page.goto("/mandate");
  await page.getByText("Detail teknis: JSON penawaran").click();
  await page.getByLabel("JSON penawaran merchant").fill(valid);
  await expect(page.getByTestId("message-badge")).toContainText("Terverifikasi");
});
