import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Uji nyata di testnet QoreChain. Hanya jalan kalau RUN_CHAIN_E2E=1 (memakai gas owner).
// Hanya /api/agent/parse yang di-mock: LLM provider sedang tidak menjawab. Semua tx burner nyata.
// Hasil: hash tx dan alamat publik ke docs/evidence/burner-ui-chain.json. Tidak ada kunci yang ditulis.
const repo = path.resolve(__dirname, "..");
const DRAFT = {
  chainId: 9800,
  maxTotal: "3000000",
  maxUnitPrice: "3000000",
  quantity: 1,
  merchantAllowlist: ["0xDB47B50454C50061a61F2180acA482651478cc5e"],
  requiredAttributes: { size: "M" },
  deliverBy: 1795000000,
  expiry: 1794990000,
  nonce: "0x" + "cd".repeat(32),
};
const TX = /Tx ([0-9A-Fa-f]{64})/;

test.describe("wallet burner di testnet", () => {
  test.skip(process.env.RUN_CHAIN_E2E !== "1", "set RUN_CHAIN_E2E=1 untuk tx nyata");
  test.setTimeout(20 * 60_000);

  test("daftar kunci, buka jendela fUSD, lalu setujui plafon dari UI", async ({ page }) => {
    await page.route("**/api/agent/parse", (route) => route.fulfill({ json: { draft: DRAFT } }));
    await page.goto("/mandate");

    await page.getByRole("button", { name: "Create key" }).click();
    await page.getByRole("textbox", { name: "Shopping request" }).fill("Beli kaos ukuran M");
    await page.getByRole("button", { name: "Translate" }).click();
    await expect(page.getByTestId("draft")).toBeVisible();

    await page.getByRole("button", { name: "Create burner wallet" }).click();
    const panel = page.getByTestId("burner-panel");
    await expect(panel.getByTestId("burner-qor")).toHaveAttribute("data-full", /^qor1/, { timeout: 120_000 });
    const qor = (await panel.getByTestId("burner-qor").getAttribute("data-full")) ?? "";
    const evm = (await panel.getByTestId("burner-evm").getAttribute("data-full")) ?? "";

    // Gas dari owner (Node). Hanya alamat publik yang dikirim sebagai argumen.
    const out = execFileSync("node", ["scripts/chain/attacks/fund-burner.mjs", qor], { cwd: repo, encoding: "utf8", timeout: 600_000 });
    expect(out).toContain('"code":0');
    const fundHash = (JSON.parse(out.trim().split("\n").pop() ?? "{}") as { txhash?: string }).txhash ?? "";

    await panel.getByRole("button", { name: "Check status" }).click();
    await expect(panel.getByText("Gas balance")).toBeVisible({ timeout: 120_000 });

    await panel.getByRole("button", { name: "Register ML-DSA key" }).click();
    const reg = panel.getByRole("status");
    await expect(reg).toContainText("Register ML-DSA key succeeded", { timeout: 300_000 });
    const registerHash = (await reg.innerText()).match(TX)?.[1] ?? "";

    await panel.getByRole("button", { name: /Open EVM window/ }).click();
    await expect(panel.getByRole("status")).toContainText("Open window", { timeout: 300_000 });
    await expect(panel.getByRole("status")).toContainText("succeeded", { timeout: 300_000 });
    const windowHash = (await panel.getByRole("status").innerText()).match(TX)?.[1] ?? "";
    await expect(panel.getByTestId("burner-window")).toContainText("open");
    await page.screenshot({ path: "docs/screenshots/burner-window-open.png", fullPage: true });

    await page.getByRole("button", { name: "Use as buyer" }).click();
    await expect(page.getByLabel("Buyer wallet address")).toHaveValue(evm);

    await page.getByRole("button", { name: "Sign mandate" }).click();
    await expect(page.getByTestId("signature-status")).toContainText("Signed");

    // Approve ada di langkah 4 (panel terpisah). Setelah sign, langkah 3 menutup, jadi jangan pakai panel setup.
    const approvePanel = page.getByTestId("burner-approve-panel");
    await approvePanel.getByRole("button", { name: /Approve fUSD to escrow/ }).click();
    await expect(page.getByTestId("burner-approve")).toContainText("approve succeeded", { timeout: 300_000 });
    const approveHash = (await page.getByTestId("burner-approve-hash").getAttribute("data-full")) ?? "";
    await expect(approvePanel.getByTestId("burner-approve-window")).toContainText("closed", { timeout: 60_000 });
    await page.screenshot({ path: "docs/screenshots/burner-approve-done.png", fullPage: true });

    fs.writeFileSync(
      path.join(repo, "docs", "evidence", "burner-ui-chain.json"),
      JSON.stringify({
        at: new Date().toISOString(),
        chain: "qorechain-diana",
        note: "tx nyata dari UI burner. Mandat diuji dengan draft tiruan karena provider LLM tidak menjawab.",
        burnerEvm: evm,
        burnerQor: qor,
        fusd: process.env.NEXT_PUBLIC_FUSD ?? null,
        escrow: process.env.NEXT_PUBLIC_ESCROW ?? null,
        txs: [
          { step: "fund-gas (owner, Node)", hash: fundHash },
          { step: "register-pqc (UI burner)", hash: registerHash },
          { step: "open-window fUSD-only, 1 tx, 0.1 QOR (UI burner)", hash: windowHash },
          { step: "approve fUSD ke escrow (UI burner)", hash: approveHash },
        ],
        windowAfter: "tertutup",
      }, null, 2) + "\n",
    );
  });
});
