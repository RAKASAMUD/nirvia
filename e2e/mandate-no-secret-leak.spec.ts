import { test, expect } from "@playwright/test";

// Kunci privat ML-DSA tidak boleh muncul di request body mana pun.
// Tes membaca kunci dari IndexedDB browser (penyimpanan halaman itu sendiri), lalu mengecek semua request.
test("kunci privat tidak pernah ada di request body", async ({ page }) => {
  const bodies: string[] = [];
  page.on("request", (r) => bodies.push(r.postData() ?? ""));

  await page.route("**/api/agent/parse", (route) =>
    route.fulfill({
      json: {
        draft: {
          chainId: 9800,
          maxTotal: "3000000",
          maxUnitPrice: "3000000",
          quantity: 1,
          merchantAllowlist: ["0xe1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"],
          requiredAttributes: { size: "M" },
          deliverBy: 1795000000,
          expiry: 1794990000,
          nonce: "0x" + "aa".repeat(32),
        },
      },
    }),
  );

  await page.goto("/mandate");
  await page.getByRole("button", { name: "Buat kunci" }).click();
  await expect(page.getByTestId("key-status")).toContainText("Kunci tersimpan");

  // Potongan tengah kunci privat, dibaca dari penyimpanan halaman. Hanya untuk pembanding di tes.
  const secretSlice = await page.evaluate(
    () =>
      new Promise<number[]>((resolve, reject) => {
        const open = indexedDB.open("nirvia-keys", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction("keys").objectStore("keys").get("root");
          get.onerror = () => reject(get.error);
          get.onsuccess = () => resolve(Array.from((get.result.secretKey as Uint8Array).slice(100, 164)));
        };
      }),
  );
  const secretHex = Buffer.from(secretSlice).toString("hex");
  expect(secretHex.length).toBe(128);

  await page.getByRole("textbox", { name: "Perintah belanja" }).fill("Beli kaos ukuran M, maksimal 3 fUSD");
  await page.getByRole("button", { name: "Terjemahkan" }).click();
  await expect(page.getByTestId("draft")).toBeVisible();

  await page.getByLabel("Alamat wallet pembeli").fill("0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0");
  await page.getByRole("button", { name: "Tanda tangani mandat" }).click();
  await expect(page.getByTestId("signature-status")).toContainText("Ditandatangani");

  for (const b of bodies) expect(b.includes(secretHex)).toBe(false);
});
