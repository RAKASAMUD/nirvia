// S4: real gas of SpikeEscrow.openOrder with two ML-DSA-87 signatures verified via pqcVerify (0x...0a01) on qorechain-diana.
// Keys: buyer = owner PQ key from ../../.env.local (must match the on-chain registered key); merchant = fresh ephemeral key.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, defineChain, parseAbi, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { pqKeyFromSeed, pqSign, pqVerify } from "@qorechain/qoresign";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..", "..");
const env = Object.fromEntries(fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1)]; }));
const RPC = "https://evm-testnet.qore.host";
const ESCROW = "0x5c817A22039D1F3f1FC4f85a7A214aa35AC74C4F";
const TOKEN = "0x81002be9d3161cDe8c99dFB141931A2CEc495B3e";
const chain = defineChain({ id: 9800, name: "qorechain-diana", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const account = privateKeyToAccount(env.DEPLOYER_PRIVATE_KEY);
const pub = createPublicClient({ chain, transport: http(RPC, { fetchOptions: { headers: { "user-agent": "nirvia-spike/0.1" } } }) });
const wal = createWalletClient({ chain, account, transport: http(RPC, { fetchOptions: { headers: { "user-agent": "nirvia-spike/0.1" } } }) });

const hexOf = (u8) => toHex(u8);
const buyer = pqKeyFromSeed(Buffer.from(env.PQC_SEED_OWNER, "hex"));
const merchant = pqKeyFromSeed(crypto.getRandomValues(new Uint8Array(32)));

const RUN = Date.now().toString(); // unique per run: orderId = keccak(intent, cart), so a repeat would be OrderReplay
const intentMsg = new TextEncoder().encode(JSON.stringify({ kind: "mandate", maxTotal: 10000000, maxUnitPrice: 5000000, quantity: 1, merchantAllowlist: ["qor1example"], expiry: 1900000000, nonce: "spike-s4-" + RUN, chainId: 9800 }));
const cartMsg = new TextEncoder().encode(JSON.stringify({ kind: "cart", merchant: "qor1example", items: [{ sku: "SKU-1", unitPrice: 5000000, qty: 1 }], total: 5000000, shipBy: 1900000000, cartNonce: "cart-s4-" + RUN }));
const intent = { pubkey: hexOf(buyer.publicKey), signature: hexOf(pqSign(buyer.secretKey, intentMsg)), message: hexOf(intentMsg) };
const cart = { pubkey: hexOf(merchant.publicKey), signature: hexOf(pqSign(merchant.secretKey, cartMsg)), message: hexOf(cartMsg) };
console.log("sizes:", { pk: (intent.pubkey.length - 2) / 2, sig: (intent.signature.length - 2) / 2, msg: intentMsg.length });
console.log("local verify:", pqVerify(buyer.publicKey, intentMsg, pqSign(buyer.secretKey, intentMsg)), pqVerify(merchant.publicKey, cartMsg, pqSign(merchant.secretKey, cartMsg)));

const erc20 = parseAbi(["function mint(address to,uint256 amount)", "function approve(address spender,uint256 amount) returns (bool)", "function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"]);
const escrowAbi = parseAbi([
  "function openOrder((bytes pubkey,bytes signature,bytes message) intent,(bytes pubkey,bytes signature,bytes message) cart,uint256 total) returns (bytes32)",
  "error PqcCallFailed()", "error PqcInvalidSignature()", "error OrderReplay()", "error TransferFailed()",
]);
const TOTAL = 5000000n; // 5 mfUSD (6 decimals)

async function send(label, req) {
  const gas = await pub.estimateGas({ account: account.address, ...req });
  const hash = await wal.sendTransaction({ ...req, gas: (gas * 12n) / 10n });
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 120000 });
  return { label, hash, status: rc.status, gasUsed: rc.gasUsed.toString(), estimateGas: gas.toString() };
}

const out = { chainId: 9800, escrow: ESCROW, token: TOKEN, buyer: account.address, steps: [] };
out.steps.push(await send("approve escrow", { to: TOKEN, data: (await import("viem")).encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, TOTAL] }) }));
const openData = (await import("viem")).encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: [intent, cart, TOTAL] });
out.calldataBytes = (openData.length - 2) / 2;
out.steps.push(await send("openOrder (2 ML-DSA-87 sigs)", { to: ESCROW, data: openData }));
// Negative: same intent, but the cart message altered after signing -> must revert with PqcInvalidSignature.
const badCart = { ...cart, message: hexOf(new TextEncoder().encode("tampered cart")) };
try {
  const d = (await import("viem")).encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: [intent, badCart, TOTAL] });
  out.steps.push(await send("openOrder with tampered cart (expect revert)", { to: ESCROW, data: d }));
} catch (e) { out.steps.push({ label: "openOrder with tampered cart (expect revert)", error: String(e.shortMessage || e.message).slice(0, 300), errorName: e.cause && e.cause.data ? e.cause.data.errorName : (e.data && e.data.errorName) || null }); }
out.balanceOfEscrow = (await pub.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [ESCROW] })).toString();
fs.writeFileSync(path.join(here, "..", "results", "openorder-gas.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
