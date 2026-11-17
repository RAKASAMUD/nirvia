// S1/S3 step 3: the agent key spends from X through MsgExecuteEVM, relayed by the owner account.
// Cases: approve (allowed), openOrder inside limits (ok), openOrder over per-tx denom limit (expect fail),
// openOrder that pushes the daily denom limit over (expect fail), and a call outside the allowlist (expect fail).
import fs from "node:fs";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST, UA, hex } from "../lib/chain.mjs";
import { ESCROW, TOKEN, pub, escrowAbi, encodeFunctionData, toHex } from "../lib/evm.mjs";
import { privateKeyToAccount } from "viem/accounts";
import { toFunctionSelector, parseAbi } from "viem";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY);
const provider = { request: async ({ method, params }) => {
  if (method === "personal_sign") return agent.signMessage({ message: { raw: params[0] } }); // EIP-191 over raw digest
  throw new Error("unsupported " + method);
} };
const erc20 = parseAbi(["function approve(address spender,uint256 amount) returns (bool)", "function transfer(address to,uint256 amount) returns (bool)"]);
const state = JSON.parse(fs.readFileSync(new URL("../out/s1-state.json", import.meta.url), "utf8"));
const results = [];

// Buyer PQ key = owner key (registered on chain); merchant key = ephemeral. Messages differ per order.
const buyerSk = keys.pqc.secretKey, buyerPk = keys.pqc.publicKey;
function orderArgs(tag, total) {
  const intentMsg = new TextEncoder().encode(JSON.stringify({ kind: "mandate", tag, maxTotal: 10000000, expiry: 1900000000, nonce: tag + "-" + Date.now() }));
  const cartMsg = new TextEncoder().encode(JSON.stringify({ kind: "cart", tag, total: Number(total), cartNonce: tag + "-" + Date.now() }));
  const m = sdk.generatePqcKeypair(crypto.randomBytes(32));
  const intent = { pubkey: toHex(buyerPk), signature: toHex(sdk.pqcSign(buyerSk, intentMsg)), message: toHex(intentMsg) };
  const cart = { pubkey: toHex(m.publicKey), signature: toHex(sdk.pqcSign(m.secretKey, cartMsg)), message: toHex(cartMsg) };
  return [intent, cart, BigInt(total)];
}

async function execute(label, to, data, gasLimit) {
  const pubkeyHex = agent.address; // 20-byte EVM key is the authenticator pubkey
  const nonceRes = await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pubkeyHex });
  const nonce = nonceRes.nonce;
  const msg = await sdk.buildMetaMaskExecuteEvm({ provider, address: agent.address, relayer: owner, chainId: CHAIN_ID, account: X_QOR, to, value: "0", data, gasLimit, nonce, digestVersion: "v2" });
  const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
  const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
  const outcome = res.code !== 0 ? "tx-rejected" : failed.length ? "execution-failed" : "execution-ok";
  const row = { label, nonceUsed: String(nonce), txhash: res.txhash, code: res.code, codespace: res.codespace, gasUsed: res.gasUsed, outcome, reason: failed[0] ? failed[0].attrs : undefined, rawLog: res.code !== 0 ? res.log : undefined };
  results.push(row); console.log(JSON.stringify(row));
  return row;
}

const openSelector = toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)");
await execute("E1 approve escrow 10 mfUSD (allowed call)", TOKEN, encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, 10000000n] }), 150000);
await execute("E2 openOrder 2 mfUSD (within per-tx 3 and daily 5)", ESCROW, encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: orderArgs("e2", 2000000) }), 900000);
await execute("E3 openOrder 5 mfUSD (over per-tx 3)", ESCROW, encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: orderArgs("e3", 5000000) }), 900000);
await execute("E4 openOrder 2 mfUSD (daily 4 of 5)", ESCROW, encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: orderArgs("e4", 2000000) }), 900000);
await execute("E5 openOrder 2 mfUSD (daily would be 6 of 5)", ESCROW, encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: orderArgs("e5", 2000000) }), 900000);
await execute("E6 token.transfer to owner 1 unit (not in allowed_evm_calls)", TOKEN, encodeFunctionData({ abi: erc20, functionName: "transfer", args: [keys.evm, 1n] }), 150000);

state.execResults = results;
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(state, null, 2));
console.log("DONE");
