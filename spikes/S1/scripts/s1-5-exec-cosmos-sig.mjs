// S1/S3 step 5: MsgExecuteEVM signed the way the chain verifies a secp256k1 authenticator:
// ECDSA over sha256(v2 digest), low-S, 64-byte r||s, with the 33-byte compressed key.
import fs from "node:fs";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ESCROW, TOKEN, pub, escrowAbi, encodeFunctionData, erc20 } from "../lib/evm.mjs";
import { secp256k1 } from "@noble/curves/secp256k1";
import { getAddress } from "viem";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const agentPriv = Buffer.from(env.AGENT_PRIVATE_KEY.replace(/^0x/, ""), "hex");
const pub33 = secp256k1.getPublicKey(agentPriv, true);
const state = JSON.parse(fs.readFileSync(new URL("../out/s1-state.json", import.meta.url), "utf8"));
const results = [];

function signCosmosStyle(digest) {
  const h = crypto.createHash("sha256").update(digest).digest();
  return secp256k1.sign(h, agentPriv, { lowS: true }).toCompactRawBytes(); // 64 bytes r||s
}
const orderArgs = (tag, total) => {
  const intentMsg = new TextEncoder().encode(JSON.stringify({ kind: "mandate", tag, maxTotal: 10000000, nonce: tag + "-" + Date.now() }));
  const cartMsg = new TextEncoder().encode(JSON.stringify({ kind: "cart", tag, total, cartNonce: tag + "-" + Date.now() }));
  const b = sdk.generatePqcKeypair(crypto.randomBytes(32));
  const a = keys.pqc;
  const hx = (u) => "0x" + Buffer.from(u).toString("hex");
  return [
    { pubkey: hx(a.publicKey), signature: hx(sdk.pqcSign(a.secretKey, intentMsg)), message: hx(intentMsg) },
    { pubkey: hx(b.publicKey), signature: hx(sdk.pqcSign(b.secretKey, cartMsg)), message: hx(cartMsg) },
    BigInt(total),
  ];
};

async function execute(label, to, data, gasLimit) {
  const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub33 })).nonce;
  const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub33, to, value: "0", data, nonce, gasLimit });
  const signature = signCosmosStyle(digest);
  const msg = sdk.executeEvmMsg({ relayer: owner, account: X_QOR, scheme: "secp256k1", pubkey: pub33, signature, to, value: "0", data, gasLimit, nonce });
  const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
  const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
  const outcome = res.code !== 0 ? "tx-rejected" : failed.length ? "execution-failed" : "execution-ok";
  const row = { label, nonceUsed: String(nonce), txhash: res.txhash, code: res.code, codespace: res.codespace, gasUsed: res.gasUsed, outcome, reason: failed[0] ? failed[0].attrs : undefined, rawLog: res.code !== 0 ? res.log : undefined };
  results.push(row); console.log(JSON.stringify(row));
  return row;
}

const erc = (fn, args) => encodeFunctionData({ abi: erc20, functionName: fn, args });
const esc = (args) => encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args });
const ONE = process.argv[2]; // optional: run a single case by key, e.g. E1
const cases = {
  E1: () => execute("E1 approve escrow 10 mfUSD (allowed call)", TOKEN, erc("approve", [ESCROW, 10000000n]), 150000),
  E2: () => execute("E2 openOrder 2 mfUSD (within per-tx 3, daily 5)", ESCROW, esc(orderArgs("e2", 2000000)), 900000),
  E3: () => execute("E3 openOrder 5 mfUSD (over per-tx 3)", ESCROW, esc(orderArgs("e3", 5000000)), 900000),
  E4: () => execute("E4 openOrder 2 mfUSD (daily 4 of 5)", ESCROW, esc(orderArgs("e4", 2000000)), 900000),
  E5: () => execute("E5 openOrder 2 mfUSD (daily would be 6 of 5)", ESCROW, esc(orderArgs("e5", 2000000)), 900000),
  E6: () => execute("E6 token.transfer 1 unit (not in allowed_evm_calls)", TOKEN, erc("transfer", [keys.evm, 1n]), 150000),
};
for (const k of ONE ? [ONE] : Object.keys(cases)) await cases[k]();
state.execResultsCosmosSig = [...(state.execResultsCosmosSig || []), ...results];
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(state, null, 2));
console.log("DONE");
