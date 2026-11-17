// S1/S3 final cases (ed25519 "evm" authenticator, relayed by the owner).
// F1 approve 3 mfUSD (<= per-tx 3)            expect ok
// F2 openOrder 3 mfUSD (allowance 3)           expect REJECT if transferFrom counts toward daily 5 (3 approved + 3 = 6), ok if not
// F3 escrow.orderUsed(...) (not in allowed_evm_calls) expect reject
// Gas: EVM gasLimit 700000 so it stays under the gas the Cosmos tx provisions for the call.
import fs from "node:fs";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ESCROW, TOKEN, escrowAbi, encodeFunctionData, erc20 } from "../lib/evm.mjs";
import { ed25519 } from "@noble/curves/ed25519";
import { hexToBytes, toHex, parseAbi } from "viem";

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
  const data = hexToBytes(dataHex);
  const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
  const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to, value: "0", data, nonce, gasLimit });
  const signature = ed25519.sign(digest, seed);
  const msg = sdk.executeEvmMsg({ relayer: owner, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to, value: "0", data, gasLimit, nonce });
  const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1500000 });
  const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
  const outcome = res.code !== 0 ? "tx-rejected" : failed.length ? "execution-failed" : "execution-ok";
  const row = { label, nonceUsed: String(nonce), txhash: res.txhash, code: res.code, gasUsed: res.gasUsed, outcome, reason: failed[0] ? failed[0].attrs : undefined, rawLog: res.code !== 0 ? res.log : undefined };
  results.push(row); console.log(JSON.stringify(row));
}

const erc = (fn, args) => encodeFunctionData({ abi: erc20, functionName: fn, args });
const esc = (args) => encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args });
const orderUsedAbi = parseAbi(["function orderUsed(bytes32) view returns (bool)"]);

await execute("F1 approve 3 mfUSD (<= per-tx 3)", TOKEN, erc("approve", [ESCROW, 3000000n]), 150000);
await execute("F2 openOrder 3 mfUSD (allowance 3)", ESCROW, esc(orderArgs("f2", 3000000)), 700000);
await execute("F3 escrow.orderUsed(0x0) (selector not in allowed_evm_calls)", ESCROW, encodeFunctionData({ abi: orderUsedAbi, functionName: "orderUsed", args: ["0x" + "00".repeat(32)] }), 100000);

state.finalCases = [...(state.finalCases || []), ...results];
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(state, null, 2));
console.log("DONE");
