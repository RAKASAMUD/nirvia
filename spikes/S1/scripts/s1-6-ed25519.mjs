// S1 step 6 (comparison): the same agent flow with an ed25519 (Phantom-style) authenticator, verified as ed25519.Verify(pubkey, digest, sig).
import fs from "node:fs";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, saveEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ESCROW, TOKEN, escrowAbi, encodeFunctionData, erc20 } from "../lib/evm.mjs";
import { ed25519 } from "@noble/curves/ed25519";
import { toFunctionSelector } from "viem";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
let env = readEnv();
if (!env.AGENT_ED25519_SEED) { saveEnv("AGENT_ED25519_SEED", crypto.randomBytes(32).toString("hex")); env = readEnv(); }
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const state = JSON.parse(fs.readFileSync(new URL("../out/s1-state.json", import.meta.url), "utf8"));

const proof = sdk.signAuthenticatorLinkEd25519({ chainId: CHAIN_ID, account: X_QOR, privateKey: seed });
const rule = {
  id: "agent-evm", enabled: true, perTxLimit: "1000000", dailyLimit: "2000000",
  allowedDenoms: ["uqor", `erc20/${TOKEN}`],
  denomLimits: [{ denom: `erc20/${TOKEN}`, perTxLimit: "3000000", dailyLimit: "5000000" }],
  allowedEvmCalls: [`${ESCROW}/${toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)")}`, `${TOKEN}/${toFunctionSelector("approve(address,uint256)")}`],
};
const linkMsgs = sdk.linkAuthenticatorMsgs({ owner, account: X_QOR, chainId: CHAIN_ID, scheme: proof.scheme, pubkey: proof.pubkey, permissions: ["evm"], expiryUnix: Math.floor(Date.now() / 1000) + 7 * 24 * 3600, label: "agent-ed25519", possessionProof: proof.possessionProof, spendingRule: rule });
const link = await sendEth({ keys, messages: linkMsgs, signMode: "hybrid", gasLimit: 600000 });
console.log("link ed25519:", link.code, link.txhash, link.log || "");
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
const to = ESCROW.length ? TOKEN : TOKEN;
const data = encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, 10000000n] });
const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to, value: "0", data, nonce, gasLimit: 150000 });
const signature = ed25519.sign(digest, seed);
const msg = sdk.executeEvmMsg({ relayer: owner, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to, value: "0", data, gasLimit: 150000, nonce });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
console.log(JSON.stringify({ label: "ed25519 E1 approve", nonce: String(nonce), code: res.code, txhash: res.txhash, gasUsed: res.gasUsed, failed: failed.map((f) => f.attrs), log: res.log || res.rawLog }));
state.ed25519Probe = { link: link.txhash, linkCode: link.code, exec: res.txhash, execCode: res.code, failed: failed.map((f) => f.attrs) };
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(state, null, 2));
