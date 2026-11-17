// Bukti A2 (cek isActive on-chain): merchant MERCHANT2 terdaftar dengan kunci PQC dan bond penuh,
// lalu tidak aktif karena bond diturunkan di bawah minimum. openOrder dengan keranjang yang ditandatangani
// kunci merchant itu harus revert MerchantNotActive (langkah isActive), bukan InvalidCartSignature.
// Kunci tidak dicetak. Hasil ke docs/evidence/a2-isactive.json. Akun uji MERCHANT2 saja, bukan toko-a.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as sdk from "@qorechain/sdk";
import { keccak256, toHex } from "viem";
import { readEnv, keyBundle, sendEth, REST, UA } from "../lib/chain.mjs";
import { deployed, FUSD, artifact, erc20Abi, pub, walletFor, sendTx, hashOf } from "./evm.mjs";
import { ensureWindow } from "./window.mjs";
import { encodeMandate, encodeCart, attrHash, signBytes, pqcOf, assertChainKey } from "./tuples.mjs";
import { encodeMsgConvertCoin, MSG_CONVERT_COIN_TYPE } from "./convert-type.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const ROLE = "MERCHANT2";
const ESCROW = deployed.NirviaEscrow, REG = deployed.NirviaRegistry;
const escrowAbi = artifact("NirviaEscrow");
const regAbi = artifact("NirviaRegistry");
const CHAIN_ID = 9800n;
const env = readEnv();
const log = [];
const rec = (row) => { log.push(row); console.log(JSON.stringify(row)); };

const mk = keyBundle({ privateKeyHex: env[`${ROLE}_PRIVATE_KEY`], pqcSeedHex: env[`${ROLE}_PQC_SEED`] });
const owner = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const { address: mAddr } = walletFor(ROLE);
assertChainKey(ROLE);
const minBond = await pub.readContract({ address: REG, abi: regAbi, functionName: "minBond" });
const delay = await pub.readContract({ address: REG, abi: regAbi, functionName: "withdrawDelay" });
const isActive = () => pub.readContract({ address: REG, abi: regAbi, functionName: "isActive", args: [mAddr] });
const bondOf = () => pub.readContract({ address: REG, abi: regAbi, functionName: "bondOf", args: [mAddr] });

// 1. Gas uqor untuk MERCHANT2 (bank)
const bal = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${mk.cosmos}`, { headers: UA })).json();
const uqor = BigInt(bal.balances?.find((b) => b.denom === "uqor")?.amount ?? "0");
if (uqor < 1_000_000n) {
  const r = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: mk.cosmos, amount: [{ denom: "uqor", amount: "3000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
  rec({ step: "gas uqor", code: r.code, txhash: r.txhash });
}

// 2. Kunci PQC terdaftar di akun (sekali)
const pqcFound = (await (await fetch(`${REST}/qorechain/pqc/v1/account/${mk.cosmos}`, { headers: UA })).json()).found === true;
if (!pqcFound) {
  const ecdsaPubkey = Buffer.from(mk.publicKey.slice(2), "hex");
  const pop = sdk.signProofOfPossession({ chainId: "qorechain-diana", account: mk.cosmos, keypair: mk.pqc });
  const msg = sdk.buildRegisterPqcKeyMsg(mk.cosmos, { pqcKeypair: mk.pqc, ecdsaPubkey, proofOfPossession: pop });
  const r = await sendEth({ keys: mk, messages: [msg], signMode: "classical", gasLimit: 400000 });
  rec({ step: "daftar ML-DSA merchant2", code: r.code, txhash: r.txhash });
}

// 3. fUSD untuk bond: konversi dari saldo bank owner bila saldo EVM kurang
const fusdEvm = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [mAddr] });
if (fusdEvm < minBond && (await bondOf()) === 0n) {
  const denom = `erc20:${FUSD}`;
  const r = await sendEth({ keys: owner, messages: [{ typeUrl: MSG_CONVERT_COIN_TYPE, value: encodeMsgConvertCoin({ coin: { denom, amount: String(minBond) }, receiver: mAddr, sender: owner.cosmos }) }], signMode: "hybrid", gasLimit: 500000 });
  rec({ step: "konversi fUSD ke merchant2", code: r.code, txhash: r.txhash, log: String(r.log ?? "").slice(0, 160) });
}

// 4. Window EVM untuk MERCHANT2, lalu daftar merchant dengan bond penuh
await ensureWindow(ROLE, { maxTxs: 12 });
if (!(await isActive()) && (await bondOf()) === 0n) {
  const a = await sendTx(ROLE, { address: FUSD, abi: erc20Abi, functionName: "approve", args: [REG, minBond] });
  rec({ step: "approve bond merchant2", txhash: a.hash, status: a.status });
  const r = await sendTx(ROLE, { address: REG, abi: regAbi, functionName: "registerMerchant", args: [hashOf("merchant2-a2"), hashOf(mk.publicKey), minBond] });
  rec({ step: "registerMerchant merchant2", txhash: r.hash, status: r.status });
}
const bondBefore = await bondOf();
const activeBefore = await isActive();
rec({ step: "keadaan sebelum penurunan bond", bond: bondBefore.toString(), minBond: minBond.toString(), isActive: activeBefore });

// 5. Turunkan bond di bawah minimum: minta tarik 1 unit (1e-6 fUSD), tunggu withdrawDelay, lalu tarik
if (activeBefore) {
  const q = await sendTx(ROLE, { address: REG, abi: regAbi, functionName: "requestWithdraw", args: [1n] });
  rec({ step: "requestWithdraw 1 unit", txhash: q.hash, status: q.status, withdrawDelaySec: Number(delay) });
  await new Promise((res) => setTimeout(res, (Number(delay) + 15) * 1000));
  const w = await sendTx(ROLE, { address: REG, abi: regAbi, functionName: "withdrawBond", args: [] });
  rec({ step: "withdrawBond", txhash: w.hash, status: w.status });
}
const bondAfter = await bondOf();
const activeAfter = await isActive();
const pubkeyLen = (await pub.readContract({ address: REG, abi: regAbi, functionName: "pubkeyOf", args: [mAddr] })).length;
rec({ step: "keadaan setelah penurunan bond", bond: bondAfter.toString(), isActive: activeAfter, pubkeyBytes: pubkeyLen });
if (activeAfter) throw new Error("merchant masih aktif; uji A2 tidak valid");

// 6. openOrder dengan keranjang yang ditandatangani MERCHANT2 dan mandat yang mengizinkannya
const ts = (await pub.getBlock()).timestamp;
const buyer = walletFor("BUYER").address, agent = walletFor("AGENTEOA").address;
const buyerPk = toHex(pqcOf("BUYER").publicKey);
const mandateMsg = encodeMandate({ escrow: ESCROW, chainId: CHAIN_ID, buyer, agent, buyerKeyHash: keccak256(buyerPk), maxTotal: 20_000_000n, maxUnitPrice: 20_000_000n, quantity: 1, merchantAllowlist: [mAddr], attributesHash: attrHash({ size: "M" }), deliverBy: ts + 3600n, expiry: ts + 7200n, nonce: toHex(crypto.getRandomValues(new Uint8Array(32))) });
const mandateSig = signBytes("BUYER", mandateMsg);
const cartMsg = encodeCart({ escrow: ESCROW, chainId: CHAIN_ID, merchant: mAddr, intentHash: keccak256(mandateMsg), total: 20_000_000n, unitPrice: 20_000_000n, qty: 1, attributesHash: attrHash({ size: "M" }), shipBy: ts + 3600n, cartNonce: toHex(crypto.getRandomValues(new Uint8Array(32))) });
const cartSig = signBytes(ROLE, cartMsg);
const req = { address: ESCROW, abi: escrowAbi, functionName: "openOrder", args: [mandateMsg, mandateSig, buyerPk, cartMsg, cartSig] };
let simulated = null;
try { await pub.simulateContract({ ...req, account: walletFor("AGENTEOA").address }); } catch (e) {
  let name = null;
  for (let x = e; x && !name; x = x.cause) name = x.data?.errorName ?? x.cause?.data?.errorName ?? null;
  simulated = name ?? String(e.shortMessage ?? e.message).split("\n")[0].slice(0, 160);
}
rec({ step: "simulasi openOrder (agent)", revert: simulated });
// Saldo agent untuk gas. openOrder membawa dua tanda tangan ML-DSA, jadi gas di bawah 3000000 ditolak (intrinsic).
const agentCosmos = walletFor("AGENTEOA").address && keyBundle({ privateKeyHex: env.AGENTEOA_PRIVATE_KEY, pqcSeedHex: env.AGENTEOA_PQC_SEED }).cosmos;
if ((await pub.getBalance({ address: walletFor("AGENTEOA").address })) < 1_000_000_000_000_000_000n) {
  const f = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: agentCosmos, amount: [{ denom: "uqor", amount: "3000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
  rec({ step: "danai gas agent (owner)", code: f.code, txhash: f.txhash });
}
// Window agent sudah habis (remaining_blocks 0). Buka lagi sebelum kirim.
await ensureWindow("AGENTEOA", { maxTxs: 12 });
const sendRow = await (async () => {
  try {
    const hash = await walletFor("AGENTEOA").wallet.writeContract({ ...req, gas: 3_000_000n });
    const r = await pub.waitForTransactionReceipt({ hash, timeout: 180000 });
    return { hash, status: r.status, block: Number(r.blockNumber) };
  } catch (e) { return { sent: false, error: String(e.shortMessage ?? e.message).split("\n")[0].slice(0, 160) }; }
})();
rec({ step: "kirim openOrder (agent)", ...sendRow });

const out = path.join(repo, "docs", "evidence", "a2-isactive.json");
fs.writeFileSync(out, JSON.stringify({
  at: new Date().toISOString(), chain: "qorechain-diana", registry: REG, escrow: ESCROW,
  merchant: mAddr, minBond: minBond.toString(), withdrawDelaySec: Number(delay), steps: log,
  verdict: { expectedRevert: "MerchantNotActive", simulatedRevert: simulated, sentStatus: sendRow.status ?? null },
}, null, 2) + "\n");
console.log("saved", out);
