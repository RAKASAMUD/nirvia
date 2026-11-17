// Simulasi saja (tanpa tx) untuk membaca nama error A6. Error BondBelowRequired ada di Registry, bukan di ABI Escrow.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, toHex, decodeErrorResult, encodeFunctionData } from "viem";
import { deployed, artifact, pub, walletFor } from "./evm.mjs";
import { encodeMandate, encodeCart, attrHash, signBytes, pqcOf } from "./tuples.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const ESCROW = deployed.NirviaEscrow;
const escrowAbi = artifact("NirviaEscrow");
const errorsAbi = [...artifact("NirviaRegistry"), ...artifact("NirviaEscrow"), ...artifact("NirviaCourt")].filter((x) => x.type === "error");
const day = BigInt(Math.floor(Date.now() / 1000)) + 86400n;
const buyerPk = toHex(pqcOf("BUYER").publicKey);
const merchant = walletFor("MERCHANT").address, agent = walletFor("AGENTEOA").address, buyer = walletFor("BUYER").address;
const m = { escrow: ESCROW, chainId: 9800n, buyer, agent, buyerKeyHash: keccak256(buyerPk), maxTotal: 100000000n, maxUnitPrice: 100000000n, quantity: 1, merchantAllowlist: [merchant], attributesHash: attrHash({ size: "M" }), deliverBy: day, expiry: day, nonce: toHex(crypto.getRandomValues(new Uint8Array(32))) };
const mandateMsg = encodeMandate(m);
const mandateSig = signBytes("BUYER", mandateMsg);
const c = { escrow: ESCROW, chainId: 9800n, merchant, intentHash: keccak256(mandateMsg), total: 70000000n, unitPrice: 70000000n, qty: 1, attributesHash: attrHash({ size: "M" }), shipBy: day - 1000n, cartNonce: toHex(crypto.getRandomValues(new Uint8Array(32))) };
const cartMsg = encodeCart(c);
const cartSig = signBytes("MERCHANT", cartMsg);
const data = encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: [mandateMsg, mandateSig, buyerPk, cartMsg, cartSig] });
let decoded = null, raw = null;
try {
  await pub.call({ account: agent, to: ESCROW, data });
} catch (e) {
  const hex = (function find(x) { if (!x) return null; if (typeof x.data === "string" && x.data.startsWith("0x")) return x.data; return find(x.cause) ?? find(x.data); })(e);
  raw = hex;
  if (hex) { try { decoded = decodeErrorResult({ abi: errorsAbi, data: hex }).errorName; } catch { decoded = "undecoded:" + hex.slice(0, 10); } }
}
console.log(JSON.stringify({ decoded, selector: raw ? raw.slice(0, 10) : null }));
fs.writeFileSync(path.join(repo, "docs", "evidence", "a6-decode.json"), JSON.stringify({ decoded, selector: raw ? raw.slice(0, 10) : null, note: "simulasi eth_call, tanpa tx; skenario A6 dengan mandat dan keranjang baru" }, null, 2) + "\n");
