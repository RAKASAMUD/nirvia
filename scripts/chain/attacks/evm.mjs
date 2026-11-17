// Helper EVM untuk uji Task 16. Kunci dibaca dari .env.local dan tidak pernah dicetak.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, defineChain, http, keccak256, stringToHex, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readEnv } from "../lib/chain.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
export const deployed = JSON.parse(fs.readFileSync(path.join(repo, "deployments", "qorechain-diana.json"), "utf8")).contracts;
export const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
export const artifact = (name) => JSON.parse(fs.readFileSync(path.join(repo, "contracts", "out", `${name}.sol`, `${name}.json`), "utf8")).abi;
export const chain = defineChain({ id: 9800, name: "QoreChain testnet", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: ["https://evm-testnet.qore.host"] } } });
export const pub = createPublicClient({ chain, transport: http() });
export const erc20Abi = [
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "value", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ type: "uint256" }] },
];

// Dompet dari kunci di .env.local untuk peran tertentu (MERCHANT, BUYER, AGENTEOA, ...).
export function walletFor(role) {
  const env = readEnv();
  const account = privateKeyToAccount(env[`${role}_PRIVATE_KEY`]);
  return { account, address: account.address, wallet: createWalletClient({ account, chain, transport: http() }) };
}

// Kirim tx dan kembalikan hash, status, dan gas. Status 0 tetap dicatat (plan: tx gagal punya hash).
export async function sendTx(role, req) {
  const { wallet, address } = walletFor(role);
  const hash = await wallet.writeContract(req);
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 180000 });
  return { role, address, hash, status: receipt.status, block: Number(receipt.blockNumber), gasUsed: receipt.gasUsed.toString() };
}

// Ulang eth_call untuk membaca alasan revert (nama error custom) tanpa mengirim tx.
export async function revertReason(role, req) {
  const { address } = walletFor(role);
  try {
    await pub.simulateContract({ ...req, account: address });
    return null;
  } catch (e) {
    const m = String(e.cause?.data?.errorName ?? e.cause?.reason ?? e.shortMessage ?? e.message ?? "").split("\n")[0];
    return m.slice(0, 200);
  }
}

export const hashOf = (s) => keccak256(stringToHex(s));
export { toHex };
