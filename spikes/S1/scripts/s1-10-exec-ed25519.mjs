// S1/S3 step 10: MsgExecuteEVM via the ed25519 "evm" authenticator.
// Fix vs earlier runs: calldata goes into the digest and the message as BYTES (hexToBytes), not as a hex string.
import fs from "node:fs";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ESCROW, TOKEN, escrowAbi, encodeFunctionData, erc20 } from "../lib/evm.mjs";
import { ed25519 } from "@noble/curves/ed25519";
import { hexToBytes, toHex, getAddress } from "viem";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const state = JSON.parse(fs.readFileSync(new URL("../out/s1-state.json", import.meta.url), "utf8"));
const results = [];

const orderArgs = (tag, total) => {
  const intentMsg = new TextEncoder().encode(JSON.stringify({ kind: "mandate", tag, maxTotal: 10000000, nonce: tag + "-" + Date.now() }));
  const cartMsg = new TextEncoder().encode(JSON.stringify({ kind: "cart", tag, total, cartNonce: tag + "-" + Date.now() }));
  const m = sdk.generatePqcKeypair(crypto.randomBytes(32));
  return [
    { pubkey: toHex(keys.pqc.publicKey), signature: toHex(sdk.pqcSign(keys.pqc.secretKey, intentMsg)), message: toHex(intentMsg) },
    { pubkey: toHex(m.publicKey), signature: toHex(sdk.pqcSign(m.secretKey, cartMsg)), message: toHex(cartMsg) },
    BigInt(total),
  ];
};

async function execute(label, to, dataHex, gasLimit) {
  const data = hexToBytes(dataHex); // BYTES for the digest and the message
  const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
  const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to, value: "0", data, nonce, gasLimit });
  const signature = ed25519.sign(digest, seed);
  const msg = sdk.executeEvmMsg({ relayer: owner, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to, value: "0", data, gasLimit, nonce });
  const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
  const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
  const outcome = res.code !== 0 ? "tx-rejected" : failed.length ? "execution-failed" : "execution-ok";
  const row = { label, nonceUsed: String(nonce), txhash: res.txhash, code: res.code, codespace: res.codespace, gasUsed: res.gasUsed, outcome, reason: failed[0] ? failed[0].attrs : undefined, rawLog: res.code !== 0 ? res.log : undefined };
  results.push(row); console.log(JSON.stringify(row));
  return row;
}

const erc = (fn, args) => encodeFunctionData({ abi: erc20, functionName: fn, args });
const esc = (args) => encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args });
const ONLY = process.argv[2];
const cases = {
  E1: () => execute("E1 approve escrow 10 mfUSD (allowed call)", TOKEN, erc("approve", [ESCROW, 10000000n]), 150000),
  E2: () => execute("E2 openOrder 2 mfUSD (within per-tx 3, daily 5)", ESCROW, esc(orderArgs("e2", 2000000)), 900000),
  E3: () => execute("E3 openOrder 5 mfUSD (over per-tx 3)", ESCROW, esc(orderArgs("e3", 5000000)), 900000),
  E4: () => execute("E4 openOrder 2 mfUSD (daily 4 of 5)", ESCROW, esc(orderArgs("e4", 2000000)), 900000),
  E5: () => execute("E5 openOrder 2 mfUSD (daily would be 6 of 5)", ESCROW, esc(orderArgs("e5", 2000000)), 900000),
  E6: () => execute("E6 token.transfer 1 unit (not in allowed_evm_calls)", TOKEN, erc("transfer", [owner.length ? keys.evm : keys.evm, 1n]), 150000),
};
for (const k of ONLY ? [ONLY] : Object.keys(cases)) await cases[k]();
state.execResultsEd25519 = [...(state.execResultsEd25519 || []), ...results];
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(state, null, 2));
console.log("DONE");
