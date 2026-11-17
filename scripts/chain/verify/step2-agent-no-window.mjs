// Task 0 Step 2: does the ed25519 agent still get MsgExecuteEVM through when the owner EVM window is CLOSED?
// Secrets are read from .env.local at runtime and never printed.
import * as sdk from "@qorechain/sdk";
import { ed25519 } from "@noble/curves/ed25519";
import { hexToBytes, toHex } from "viem";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST, UA } from "../lib/chain.mjs";
import { ESCROW, TOKEN, erc20, encodeFunctionData } from "../lib/evm.mjs";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc"; // agent (authenticator), from FINDINGS
const env = readEnv();
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;

const windowOf = async (addr) =>
  (await (await fetch(`${REST}/qorechain/pqc/v1/evm_window/${addr}`, { headers: UA })).json());

const before = await windowOf(owner);
console.log("owner window before:", JSON.stringify({ found: before.found, live: before.live, remaining_blocks: before.remaining_blocks }));

if (before.live === true) {
  const close = await sendEth({ keys, messages: [sdk.closeEvmWindowMsg(owner)], signMode: "hybrid", gasLimit: 300000 });
  console.log("close window tx:", JSON.stringify({ stage: close.stage, code: close.code, txhash: close.txhash, gasUsed: close.gasUsed, log: close.code !== 0 ? close.log : undefined }));
  if (close.code !== 0) { console.log("RESULT: close window FAILED"); process.exit(1); }
}

const after = await windowOf(owner);
console.log("owner window after close:", JSON.stringify({ found: after.found, live: after.live }));
if (after.live === true) { console.log("RESULT: window still live, test invalid"); process.exit(1); }

// Agent MsgExecuteEVM: approve(ESCROW, 0) on the allowed token call. Zero amount, so no spend.
const data = hexToBytes(encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, 0n] }));
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
const gasLimit = 150000;
const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to: TOKEN, value: "0", data, nonce, gasLimit });
const signature = ed25519.sign(digest, seed);
const msg = sdk.executeEvmMsg({ relayer: owner, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to: TOKEN, value: "0", data, gasLimit, nonce });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
const outcome = res.code !== 0 ? "tx-rejected" : failed.length ? "execution-failed" : "execution-ok";
console.log(JSON.stringify({ label: "agent MsgExecuteEVM approve(ESCROW,0) with owner window CLOSED", txhash: res.txhash, stage: res.stage, code: res.code, codespace: res.codespace, gasUsed: res.gasUsed, outcome, failedEvent: failed[0] ? failed[0].attrs : undefined, rawLog: res.code !== 0 ? res.log : undefined }, null, 2));
console.log(outcome === "execution-ok" ? "RESULT: PASS (window not required)" : "RESULT: FAIL");
