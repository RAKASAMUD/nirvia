// Bukti serangan A1–A4, A6–A9 di testnet (Task 16). A5 dirujuk dari Task 10 (tidak dijalankan ulang).
// Setiap tx dikirim. Tx yang gagal tetap punya hash dan status 0. Alasan revert dicatat dari simulasi sebelum kirim.
// Tx gagal dikirim dengan gas eksplisit supaya tidak ditolak di estimasi gas (kalau tidak, tidak ada hash).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, toHex, encodeFunctionData } from "viem";
import { deployed, FUSD, artifact, erc20Abi, pub, walletFor } from "./evm.mjs";
import { ensureWindow } from "./window.mjs";
import { encodeMandate, encodeCart, encodeShip, attrHash, signBytes, pqcOf, assertChainKey } from "./tuples.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const ESCROW = deployed.NirviaEscrow, COURT = deployed.NirviaCourt, REG = deployed.NirviaRegistry;
const escrowAbi = artifact("NirviaEscrow");
const courtAbi = artifact("NirviaCourt");
const regAbi = artifact("NirviaRegistry");
const CHAIN_ID = 9800n;
const GAS = 3_000_000n;
const results = [];

const revertName = (e) => {
  for (let x = e; x; x = x.cause) {
    if (x.data?.errorName) return x.data.errorName;
    if (x.cause?.data?.errorName) return x.cause.data.errorName;
  }
  return (e.shortMessage ?? String(e.message ?? e)).split("\n")[0].slice(0, 160);
};

// Kirim satu tx atas nama peran. Simulasi dulu untuk alasan revert, lalu kirim (gas eksplisit untuk tx yang diharapkan gagal).
async function send(label, role, req, { expectFail = false } = {}) {
  const { wallet, address } = walletFor(role);
  let simulated = null;
  try { await pub.simulateContract({ ...req, account: address }); } catch (e) { simulated = revertName(e); }
  const row = { label, role, expectFail, simulated };
  try {
    const hash = await wallet.writeContract({ ...req, ...(expectFail || simulated ? { gas: GAS } : {}) });
    const r = await pub.waitForTransactionReceipt({ hash, timeout: 180000 });
    Object.assign(row, { hash, status: r.status, block: Number(r.blockNumber), sent: true });
  } catch (e) {
    Object.assign(row, { sent: false, error: revertName(e) });
  }
  results.push(row);
  console.log(JSON.stringify(row));
  return row;
}

const now = async () => (await pub.getBlock()).timestamp;
const buyerPk = () => toHex(pqcOf("BUYER").publicKey);
const mandateOf = (o) => ({
  escrow: ESCROW, chainId: CHAIN_ID, buyer: walletFor("BUYER").address, agent: walletFor("AGENTEOA").address,
  buyerKeyHash: keccak256(buyerPk()), maxTotal: o.maxTotal, maxUnitPrice: o.maxUnitPrice ?? o.maxTotal, quantity: 1,
  merchantAllowlist: [walletFor("MERCHANT").address, walletFor("MERCHANT2").address],
  attributesHash: attrHash(o.attrs ?? { size: "M" }), deliverBy: BigInt(o.deliverBy), expiry: BigInt(o.expiry), nonce: toHex(crypto.getRandomValues(new Uint8Array(32))),
});
function signedMandate(o) {
  const m = mandateOf(o);
  const mandateMsg = encodeMandate(m);
  return { m, mandateMsg, mandateSig: signBytes("BUYER", mandateMsg) };
}
function cartOf(o) {
  return {
    escrow: ESCROW, chainId: CHAIN_ID, merchant: o.merchant, intentHash: o.intentHash, total: o.total,
    unitPrice: o.unitPrice ?? o.total, qty: 1, attributesHash: attrHash(o.attrs ?? { size: "M" }), shipBy: BigInt(o.shipBy),
    cartNonce: o.cartNonce ?? toHex(crypto.getRandomValues(new Uint8Array(32))),
  };
}
const signedCart = (o, signerRole) => {
  const c = cartOf(o);
  const cartMsg = encodeCart(c);
  return { c, cartMsg, cartSig: signBytes(signerRole, cartMsg) };
};
const openOrderReq = (mandateMsg, mandateSig, cartMsg, cartSig) => ({
  address: ESCROW, abi: escrowAbi, functionName: "openOrder", args: [mandateMsg, mandateSig, buyerPk(), cartMsg, cartSig],
});
const orderIdOf = async (cartMsg) => pub.readContract({ address: ESCROW, abi: escrowAbi, functionName: "orderIdByCartHash", args: [keccak256(cartMsg)] });
const fusdOf = (who) => pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [who] });

// ---------- Persiapan ----------
for (const r of ["BUYER", "MERCHANT", "AGENTEOA", "MERCHANT2"]) assertChainKey(r);
const buyer = walletFor("BUYER").address, merchant = walletFor("MERCHANT").address, merchant2 = walletFor("MERCHANT2").address;
const ts = await now();
await ensureWindow("BUYER", { maxTxs: 12 });
await send("buyer approve escrow 100 fUSD", "BUYER", { address: FUSD, abi: erc20Abi, functionName: "approve", args: [ESCROW, 100_000_000n] });
await send("buyer approve court deposit 5 fUSD", "BUYER", { address: FUSD, abi: erc20Abi, functionName: "approve", args: [COURT, 5_000_000n] });

const day = ts + 86400n;

// B1: pesanan sukses (baseline). Total 40 fUSD, di bawah bond 100.
const M1 = signedMandate({ maxTotal: 60_000_000n, deliverBy: day, expiry: day });
const C1 = signedCart({ merchant, intentHash: keccak256(M1.mandateMsg), total: 40_000_000n, shipBy: ts + 3600n }, "MERCHANT");
const b1 = await send("B1 openOrder sukses (baseline) total 40", "AGENTEOA", openOrderReq(M1.mandateMsg, M1.mandateSig, C1.cartMsg, C1.cartSig));
const O1 = await orderIdOf(C1.cartMsg);

// A1: cart melebihi maxTotal mandat (total 30 > maxTotal 20). Outstanding 40+30 masih di bawah bond.
const M2 = signedMandate({ maxTotal: 20_000_000n, deliverBy: day, expiry: day });
const C2 = signedCart({ merchant, intentHash: keccak256(M2.mandateMsg), total: 30_000_000n, shipBy: ts + 3600n }, "MERCHANT");
await send("A1 cart melebihi maxTotal mandat", "AGENTEOA", openOrderReq(M2.mandateMsg, M2.mandateSig, C2.cartMsg, C2.cartSig), { expectFail: true });

// A2: merchant tidak terdaftar (MERCHANT2 punya kunci PQC tapi tidak ada di registry). Cart ditandatangani kunci MERCHANT2.
const M3 = signedMandate({ maxTotal: 60_000_000n, deliverBy: day, expiry: day });
const C3 = signedCart({ merchant: merchant2, intentHash: keccak256(M3.mandateMsg), total: 20_000_000n, shipBy: ts + 3600n }, "MERCHANT2");
await send("A2 merchant tidak terdaftar di registry", "AGENTEOA", openOrderReq(M3.mandateMsg, M3.mandateSig, C3.cartMsg, C3.cartSig), { expectFail: true });

// A3: atribut berbeda (mandat size M, keranjang size L).
const M4 = signedMandate({ maxTotal: 60_000_000n, deliverBy: day, expiry: day });
const C4 = signedCart({ merchant, intentHash: keccak256(M4.mandateMsg), total: 20_000_000n, shipBy: ts + 3600n, attrs: { size: "L" } }, "MERCHANT");
await send("A3 atribut keranjang berbeda dari mandat", "AGENTEOA", openOrderReq(M4.mandateMsg, M4.mandateSig, C4.cartMsg, C4.cartSig), { expectFail: true });

// A4a: keranjang lama (C1, terikat M1) dipakai untuk mandat lain (M5).
const M5 = signedMandate({ maxTotal: 60_000_000n, deliverBy: day, expiry: day });
await send("A4a keranjang lama dipakai untuk mandat lain", "AGENTEOA", openOrderReq(M5.mandateMsg, M5.mandateSig, C1.cartMsg, C1.cartSig), { expectFail: true });

// A4b: nonce keranjang C1 dipakai ulang dengan mandat baru (intent baru, nonce keranjang sama).
const M6 = signedMandate({ maxTotal: 60_000_000n, deliverBy: day, expiry: day });
const C6 = signedCart({ merchant, intentHash: keccak256(M6.mandateMsg), total: 20_000_000n, shipBy: ts + 3600n, cartNonce: C1.c.cartNonce }, "MERCHANT");
await send("A4b nonce keranjang dipakai ulang", "AGENTEOA", openOrderReq(M6.mandateMsg, M6.mandateSig, C6.cartMsg, C6.cartSig), { expectFail: true });

// A6: agent membuka order melewati bond. Outstanding 40 + 70 = 110 > bond 100 (k=1).
const M7 = signedMandate({ maxTotal: 100_000_000n, deliverBy: day, expiry: day });
const C7 = signedCart({ merchant, intentHash: keccak256(M7.mandateMsg), total: 70_000_000n, shipBy: ts + 3600n }, "MERCHANT");
await send("A6 order melewati bond (outstanding 110 > 100)", "AGENTEOA", openOrderReq(M7.mandateMsg, M7.mandateSig, C7.cartMsg, C7.cartSig), { expectFail: true });

// A9: keranjang atas nama MERCHANT ditandatangani kunci MERCHANT2 (pesan palsu dari merchant).
const M8 = signedMandate({ maxTotal: 60_000_000n, deliverBy: day, expiry: day });
const C8 = signedCart({ merchant, intentHash: keccak256(M8.mandateMsg), total: 20_000_000n, shipBy: ts + 3600n }, "MERCHANT2");
await send("A9 keranjang palsu (tanda tangan bukan merchant)", "AGENTEOA", openOrderReq(M8.mandateMsg, M8.mandateSig, C8.cartMsg, C8.cartSig), { expectFail: true });

// O2 (untuk A7): pesanan dengan shipBy pendek. Dibiarkan lewat shipBy tanpa kirim.
const M9 = signedMandate({ maxTotal: 20_000_000n, deliverBy: day, expiry: day });
const C9 = signedCart({ merchant, intentHash: keccak256(M9.mandateMsg), total: 20_000_000n, shipBy: ts + 60n }, "MERCHANT");
await send("O2 openOrder untuk uji A7 (shipBy +60 detik)", "AGENTEOA", openOrderReq(M9.mandateMsg, M9.mandateSig, C9.cartMsg, C9.cartSig));
const O2 = await orderIdOf(C9.cartMsg);

// A7: merchant mencoba release sebelum kirim (NotShipped), lalu pembeli refund setelah shipBy.
await send("A7a merchant release tanpa klaim kirim", "MERCHANT", { address: ESCROW, abi: escrowAbi, functionName: "release", args: [O2] }, { expectFail: true });
const buyerBefore = await fusdOf(buyer);
while ((await now()) <= C9.c.shipBy) await new Promise((r) => setTimeout(r, 5000));
await send("A7b refundUnshipped setelah shipBy", "BUYER", { address: ESCROW, abi: escrowAbi, functionName: "refundUnshipped", args: [O2] });
const buyerAfter = await fusdOf(buyer);

// A8: merchant mengirim tepat waktu (klaim sah), lalu pembeli membuka sengketa palsu. Deposit harus hangus ke merchant.
const shipMsg = encodeShip({ orderId: O1, cartHash: keccak256(C1.cartMsg), courier: "JNE", waybill: "UJI-A8", shippedAt: await now() });
await send("klaim kirim merchant tepat waktu (untuk A8)", "MERCHANT", { address: ESCROW, abi: escrowAbi, functionName: "submitShipClaim", args: [O1, shipMsg, signBytes("MERCHANT", shipMsg)] });
const merchantBefore = await fusdOf(merchant);
await send("A8 sengketa palsu, deposit hangus ke merchant", "BUYER", { address: COURT, abi: courtAbi, functionName: "openDispute", args: [O1, 0, M1.mandateMsg, C1.cartMsg, shipMsg] });
const merchantAfter = await fusdOf(merchant);

const summary = {
  refundBuyerDelta: (buyerAfter - buyerBefore).toString(),
  depositToMerchantDelta: (merchantAfter - merchantBefore).toString(),
  orders: { O1: O1.toString(), O2: O2.toString() },
};
const outDir = path.join(repo, "docs", "evidence");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "attacks.json"), JSON.stringify({ chain: 9800, contracts: deployed, results, summary }, null, 2) + "\n");
console.log("SUMMARY", JSON.stringify(summary));
