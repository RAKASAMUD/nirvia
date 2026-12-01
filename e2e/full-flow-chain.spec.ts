import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { keccak256, createPublicClient, http, type Hex } from "viem";
import { pqKeyFromSeed } from "@qorechain/qoresign";
import { stubWallet, MERCHANT2 } from "./wallet-stub";
import { escrowAbi } from "../src/lib/chain/order-abi";

// Alur pembeli lengkap di testnet QoreChain (qorechain-diana, chain 9800, fUSD tanpa nilai), lewat UI /mandate dan /dashboard.
// Hanya jalan kalau RUN_CHAIN_E2E=1. Tidak ada stub: LLM, tx burner, relay, dan pembacaan order semuanya nyata.
// Kunci merchant demo dibaca dari .env.local di proses tes dan hanya dimasukkan ke IndexedDB browser merchant (tidak dicetak, tidak ditulis).
// Bukti publik ke docs/evidence/full-flow-chain.json dan docs/screenshots/flow-*.png.
const repo = path.resolve(__dirname, "..");
// FLOW_MERCHANT=NUSANTARA menjalankan alur yang sama dengan pilot merchant Nusantara Motor (wallet dikelola tim).
const PILOT = process.env.FLOW_MERCHANT === "NUSANTARA";
const FLOW = PILOT
  ? { role: "NUSANTARA", merchant: "0xcd67Fbe80E631eD1dee12e19e6b3B7C5C794A88D", prompt: "beliin oli yamalube matic, maksimal 1 fUSD, kirim dalam 3 hari", prefix: "pilot", evidence: "merchant-pilot-chain.json" }
  : { role: "MERCHANT2", merchant: MERCHANT2, prompt: "a white t-shirt size M under 3 fUSD within 3 days", prefix: "flow", evidence: "full-flow-chain.json" };
const SHOT = (n: string) => path.join(repo, "docs", "screenshots", `${FLOW.prefix}-${n}.png`);
const EVM_RPC = "https://evm-testnet.qore.host";
const REST = "https://api-testnet.qore.host";
const TX = /Tx ([0-9A-Fa-f]{64})/;
const BUSY = /AI provider is busy|busy or unavailable/i;

function envLocal(key: string): string {
  const t = fs.readFileSync(path.join(repo, ".env.local"), "utf8");
  const m = t.match(new RegExp(`^${key}=(.*)$`, "m"));
  if (!m) throw new Error(`${key} tidak ada di .env.local`);
  return m[1].trim();
}

// Receipt tx Cosmos (register, window, open-order) dari REST. Mengembalikan kode dan tinggi blok.
async function cosmosTx(hash: string): Promise<{ code: number; height: string }> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${REST}/cosmos/tx/v1beta1/txs/${hash.replace(/^0x/, "")}`);
    if (r.ok) {
      const j = (await r.json()) as { tx_response: { code: number; height: string } };
      return { code: j.tx_response.code, height: j.tx_response.height };
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
  throw new Error(`tx ${hash} tidak ditemukan di REST`);
}

// Kirim lalu tunggu hasil LLM nyata. Kalau provider sibuk, tunggu dan kirim ulang.
async function sendWithRetry(page: Page, text: string, done: () => Promise<void>, tries = 8) {
  for (let i = 0; i < tries; i++) {
    await page.getByLabel("Message to the agent").fill(text);
    await page.getByRole("button", { name: "Send" }).click();
    try {
      await done();
      return;
    } catch {
      const busy = await page.getByText(BUSY).count();
      if (!busy && i > 1) throw new Error("tidak ada hasil dan bukan pesan busy");
      await page.waitForTimeout(15_000);
    }
  }
  throw new Error("LLM tetap sibuk setelah beberapa percobaan");
}

test.describe("alur pembeli lengkap di testnet", () => {
  test.skip(process.env.RUN_CHAIN_E2E !== "1", "set RUN_CHAIN_E2E=1 untuk tx nyata");
  test.setTimeout(30 * 60_000);
  test.use({ viewport: { width: 1440, height: 900 } });

  test("burner, mandat, produk, approve, cart merchant, open-order, status order", async ({ context }) => {
    const ev: Record<string, unknown> = { at: new Date().toISOString(), chain: "qorechain-diana", chainId: 9800 };
    const done: string[] = [];
    const txs: unknown[] = [];
    ev.txs = txs;
    try {
    const buyer = await context.newPage();
    let evmAddr = "";
    let cartMsg: Hex | null = null;
    let mandateMsg: Hex | null = null;
    let relay: { status?: string; txHash?: string; orderId?: string; reason?: string } = {};
    buyer.on("request", (r) => {
      if (r.url().includes("/api/relay/open-order") && r.method() === "POST") {
        const b = JSON.parse(r.postData() ?? "{}") as { mandateMsg?: Hex; cartMsg?: Hex };
        mandateMsg = b.mandateMsg ?? null;
        cartMsg = b.cartMsg ?? null;
        // Isi permintaan relay hanya data publik (pesan, tanda tangan, kunci publik). Disimpan untuk diagnosa bila tx gagal.
        fs.mkdirSync(path.join(repo, "test-results"), { recursive: true });
        fs.writeFileSync(path.join(repo, "test-results", "last-relay-request.json"), JSON.stringify({ burner: evmAddr, ...b }));
      }
    });
    buyer.on("response", async (r) => {
      if (r.url().includes("/api/relay/open-order")) relay = (await r.json().catch(() => ({}))) as typeof relay;
    });

    // 1. Burner key
    await buyer.goto("/mandate");
    await buyer.getByRole("button", { name: "Create key" }).click();
    await expect(buyer.getByTestId("key-status")).toContainText("Key saved", { timeout: 60_000 });
    await buyer.screenshot({ path: SHOT("01-key"), fullPage: true });

    done.push("1 burner key");
    // 2. Instruksi -> draf mandat dari LLM nyata
    await sendWithRetry(buyer, FLOW.prompt, async () => {
      await expect(buyer.getByTestId("draft")).toBeVisible({ timeout: 45_000 });
    });
    ev.draftText = await buyer.getByTestId("draft").innerText();
    await buyer.screenshot({ path: SHOT("02-draft"), fullPage: true });

    done.push("2 draft mandate (LLM nyata)");
    // Burner wallet: gas dari owner, fUSD dari BUYER testnet (skrip Node, kunci tidak keluar dari .env.local).
    await buyer.getByRole("button", { name: "Create burner wallet" }).click();
    const panel = buyer.getByTestId("burner-panel");
    await expect(panel.getByTestId("burner-qor")).toHaveAttribute("data-full", /^qor1/, { timeout: 120_000 });
    const qor = (await panel.getByTestId("burner-qor").getAttribute("data-full")) ?? "";
    const evm = (await panel.getByTestId("burner-evm").getAttribute("data-full")) ?? "";
    ev.burnerEvm = evm;
    evmAddr = evm;
    ev.burnerQor = qor;

    const gasOut = execFileSync("node", ["scripts/chain/attacks/fund-burner.mjs", qor], { cwd: repo, encoding: "utf8", timeout: 600_000 });
    expect(gasOut).toContain('"code":0');
    const fundGas = JSON.parse(gasOut.trim().split("\n").pop() ?? "{}") as { txhash?: string };
    const fusdOut = execFileSync("node", ["scripts/chain/attacks/fund-burner-fusd.mjs", evm, "3000000"], { cwd: repo, encoding: "utf8", timeout: 600_000 });
    const fundFusd = JSON.parse(fusdOut.trim().split("\n").pop() ?? "{}") as { txhash?: string; status?: string; block?: number };
    expect(fundFusd.status).toBe("success");

    await panel.getByRole("button", { name: "Check status" }).click();
    await expect(panel.getByText("Gas balance")).toBeVisible({ timeout: 120_000 });
    await panel.getByRole("button", { name: "Register ML-DSA key" }).click();
    const reg = panel.getByRole("status");
    await expect(reg).toContainText("Register ML-DSA key succeeded", { timeout: 300_000 });
    const registerHash = (await reg.innerText()).match(TX)?.[1] ?? "";
    await panel.getByRole("button", { name: /Open EVM window/ }).click();
    await expect(panel.getByRole("status")).toContainText("succeeded", { timeout: 300_000 });
    const windowHash = (await panel.getByRole("status").innerText()).match(TX)?.[1] ?? "";
    await expect(panel.getByTestId("burner-window")).toContainText("open");
    await buyer.screenshot({ path: SHOT("03-burner-ready"), fullPage: true });

    done.push("burner funded+registered+window");
    // 3. Sign mandate (ML-DSA di browser)
    await buyer.getByRole("button", { name: "Use as buyer" }).click();
    await expect(buyer.getByLabel("Buyer wallet address")).toHaveValue(evm);
    await buyer.getByRole("button", { name: "Sign mandate" }).click();
    await expect(buyer.getByTestId("signature-status")).toContainText("Signed");
    await buyer.screenshot({ path: SHOT("04-signed"), fullPage: true });

    done.push("3 mandate signed");
    // 4. Kartu produk dari /api/agent/select (LLM nyata; ada tombol Try again kalau gagal)
    const product = buyer.getByTestId("product-card");
    for (let i = 0; i < 8; i++) {
      try {
        await expect(product).toContainText("fUSD", { timeout: 45_000 });
        break;
      } catch {
        const retry = product.getByRole("button", { name: "Try again" });
        if (i === 7 || !(await retry.count())) throw new Error("kartu produk tidak muncul");
        await buyer.waitForTimeout(15_000);
        await retry.click();
      }
    }
    ev.product = await product.innerText();
    await buyer.screenshot({ path: SHOT("05-product"), fullPage: true });

    done.push("4 product card (LLM nyata)");
    // 5. Approve escrow dari burner (tx nyata)
    const approvePanel = buyer.getByTestId("burner-approve-panel");
    await approvePanel.getByRole("button", { name: /Approve fUSD to escrow/ }).click();
    await expect(buyer.getByTestId("burner-approve")).toContainText("approve succeeded", { timeout: 300_000 });
    const approveHash = ((await buyer.getByTestId("burner-approve-hash").getAttribute("data-full")) ?? "") as Hex;
    await buyer.screenshot({ path: SHOT("06-approved"), fullPage: true });

    done.push("5 approve escrow (tx nyata)");
    {
      // Receipt dibaca ulang dari RPC/REST, bukan dari teks UI.
      const pubEarly = createPublicClient({ transport: http(EVM_RPC) });
      const approveReceipt = await pubEarly.getTransactionReceipt({ hash: approveHash });
      expect(approveReceipt.status).toBe("success");
      const reg2 = await cosmosTx(registerHash);
      const win2 = await cosmosTx(windowHash);
      const gas2 = await cosmosTx(fundGas.txhash ?? "");
      for (const x of [reg2, win2, gas2]) expect(x.code).toBe(0);
      txs.push(
        { step: "fund-gas QOR (owner, Node)", type: "cosmos", hash: fundGas.txhash, code: gas2.code, height: gas2.height },
        { step: "fund fUSD 3.0 (BUYER testnet, Node)", type: "evm", hash: fundFusd.txhash, status: fundFusd.status, block: fundFusd.block },
        { step: "register-pqc (UI burner)", type: "cosmos", hash: registerHash, code: reg2.code, height: reg2.height },
        { step: "open-window fUSD-only (UI burner)", type: "cosmos", hash: windowHash, code: win2.code, height: win2.height },
        { step: "approve fUSD ke escrow (UI burner)", type: "evm", hash: approveHash, status: approveReceipt.status, block: Number(approveReceipt.blockNumber) },
      );
    }
    // 6. Request cart -> merchant menandatangani di /dashboard dengan kunci ML-DSA MERCHANT2
    await buyer.getByRole("button", { name: "Request cart" }).click();
    await expect(buyer.getByTestId("cart-waiting")).toBeVisible({ timeout: 20_000 });
    await buyer.screenshot({ path: SHOT("07-cart-requested"), fullPage: true });

    const merchant = await context.newPage();
    await stubWallet(merchant, FLOW.merchant);
    await merchant.goto("/dashboard");
    await expect(merchant.getByRole("navigation", { name: "Merchant sections" })).toBeVisible({ timeout: 60_000 });
    {
      const seed = Uint8Array.from(Buffer.from(envLocal(`${FLOW.role}_PQC_SEED`).replace(/^0x/, ""), "hex"));
      const kp = pqKeyFromSeed(seed);
      await merchant.evaluate(
        async ({ pub, sec }) => {
          const db: IDBDatabase = await new Promise((res, rej) => {
            const q = indexedDB.open("nirvia-keys", 1);
            q.onupgradeneeded = () => q.result.createObjectStore("keys");
            q.onsuccess = () => res(q.result);
            q.onerror = () => rej(q.error);
          });
          await new Promise<void>((res, rej) => {
            const t = db.transaction("keys", "readwrite");
            t.objectStore("keys").put({ publicKey: new Uint8Array(pub), secretKey: new Uint8Array(sec), createdAt: Date.now() }, "merchant");
            t.oncomplete = () => res();
            t.onerror = () => rej(t.error);
          });
          db.close();
        },
        { pub: Array.from(kp.publicKey), sec: Array.from(kp.secretKey) },
      );
    }
    await merchant.getByRole("button", { name: "Store & bond" }).click();
    await merchant.getByRole("button", { name: "Create or load ML-DSA key" }).click();
    await expect(merchant.getByTestId("merchant-key")).toBeVisible();
    await merchant.getByRole("button", { name: /Cart requests/ }).click();
    const req = merchant.getByTestId("cart-request");
    await expect(req).toBeVisible({ timeout: 30_000 });
    await req.getByRole("button", { name: "Sign cart" }).click();
    await expect(merchant.getByText("Cart sent to buyer")).toBeVisible({ timeout: 30_000 });
    await merchant.screenshot({ path: SHOT("08-merchant-signed"), fullPage: true });

    done.push("6 cart signed by merchant");
    // 7. Cart verified -> Accept and lock -> relay open-order
    await expect(buyer.getByTestId("verified-card")).toContainText("CART VERIFIED", { timeout: 60_000 });
    await buyer.screenshot({ path: SHOT("09-cart-verified"), fullPage: true });
    done.push("7a cart verified card");
    await buyer.getByRole("button", { name: /Accept and lock/ }).click();
    await expect.poll(() => relay.status, { timeout: 300_000 }).toBeTruthy();
    ev.openOrderResponse = { status: relay.status, txHash: relay.txHash ?? null, reason: relay.reason ?? null };
    expect(relay.status).toBe("ok");
    await expect(buyer.getByTestId("verified-card")).toContainText("Offer accepted", { timeout: 60_000 });
    const orderId = relay.orderId ?? "";
    expect(orderId).toMatch(/^\d+$/);
    await buyer.screenshot({ path: SHOT("10-order-opened"), fullPage: true });

    // 8. Status order dari chain, di UI /order dan lewat RPC langsung
    await buyer.goto(`/order?id=${orderId}`);
    await expect(buyer.getByText("held in escrow", { exact: false }).first()).toBeVisible({ timeout: 60_000 });
    await expect(buyer.getByTestId("order-state")).toBeVisible();
    await buyer.screenshot({ path: SHOT("11-order-status"), fullPage: true });

    const pub = createPublicClient({ transport: http(EVM_RPC) });
    const escrow = envLocal("NEXT_PUBLIC_ESCROW") as Hex;
    const o = (await pub.readContract({ address: escrow, abi: escrowAbi, functionName: "orderOf", args: [BigInt(orderId)] })) as unknown as {
      buyer: string;
      merchant: string;
      total: bigint;
      state: number;
    };
    expect(o.state).toBe(1);
    expect(o.buyer.toLowerCase()).toBe(evm.toLowerCase());
    expect(o.merchant.toLowerCase()).toBe(FLOW.merchant.toLowerCase());

    // open-order dikirim RELAYER sebagai tx EVM biasa, jadi receipt dibaca lewat RPC EVM.
    const open2 = await pub.getTransactionReceipt({ hash: (relay.txHash ?? "") as Hex });
    expect(open2.status).toBe("success");

    ev.mandateHash = mandateMsg ? keccak256(mandateMsg) : null;
    ev.cartHash = cartMsg ? keccak256(cartMsg) : null;
    ev.merchant = FLOW.merchant;
    if (PILOT) ev.merchantName = "Nusantara Motor (pilot; wallet dikelola tim atas nama merchant)";
    ev.escrow = escrow;
    ev.fusd = envLocal("NEXT_PUBLIC_FUSD");
    ev.orderId = orderId;
    ev.orderOnChain = { state: o.state, stateLabel: "held in escrow", total: o.total.toString(), buyer: o.buyer, merchant: o.merchant };
    txs.push({ step: "open-order (relay, tx EVM dari RELAYER)", type: "evm", hash: relay.txHash, status: open2.status, block: Number(open2.blockNumber), from: open2.from });
    done.push("7 open-order on chain", "8 order status from chain");
    } finally {
      // Bukti publik ditulis walau alur berhenti di tengah, supaya langkah yang gagal tercatat apa adanya.
      ev.stepsReached = done;
      fs.writeFileSync(path.join(repo, "docs", "evidence", FLOW.evidence), JSON.stringify(ev, null, 2) + "\n");
    }
  });
});
