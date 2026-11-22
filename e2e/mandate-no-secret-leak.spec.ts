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

  await page.route("**/api/agent/select", (route) => route.fulfill({ json: { proposal: { merchant: "0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8", total: "2000000", unitPrice: "2000000", qty: 1, attributesHash: "0x" + "11".repeat(32), shipBy: 1799000000, reason: "uji", sku: "baju-kaos-M", title: "Kaos", attributes: { size: "M" }, merchantName: "Uji" } } }));
  await page.goto("/mandate");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByTestId("key-status")).toContainText("Key saved", { timeout: 60_000 });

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

  await page.getByLabel("Message to the agent").fill("Beli kaos ukuran M, maksimal 3 fUSD");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("draft")).toBeVisible();

  await page.getByLabel("Buyer wallet address").fill("0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0");
  await page.getByRole("button", { name: "Sign mandate" }).click();
  await expect(page.getByTestId("signature-status")).toContainText("Signed");

  for (const b of bodies) expect(b.includes(secretHex)).toBe(false);
});
