// Differential probe: ed25519 authenticator with permission "send" executes 1 uqor on the NATIVE lane (MsgExecuteCosmos).
import fs from "node:fs";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, saveEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { TOKEN } from "../lib/evm.mjs";
import { ed25519 } from "@noble/curves/ed25519";
import { toFunctionSelector } from "viem";
const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
let env = readEnv();
if (!env.AGENT2_ED25519_SEED) { saveEnv("AGENT2_ED25519_SEED", crypto.randomBytes(32).toString("hex")); env = readEnv(); }
const seed = Buffer.from(env.AGENT2_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const proof = sdk.signAuthenticatorLinkEd25519({ chainId: CHAIN_ID, account: X_QOR, privateKey: seed });
const rule = { id: "agent-send", enabled: true, perTxLimit: "1000000", dailyLimit: "2000000", allowedDenoms: ["uqor"] };
const link = await sendEth({ keys, messages: sdk.linkAuthenticatorMsgs({ owner, account: X_QOR, chainId: CHAIN_ID, scheme: proof.scheme, pubkey: proof.pubkey, permissions: ["send"], expiryUnix: Math.floor(Date.now() / 1000) + 7 * 24 * 3600, label: "probe-send", possessionProof: proof.possessionProof, spendingRule: rule }), signMode: "hybrid", gasLimit: 600000 });
console.log("link send-permission:", link.code, link.txhash, link.log || "");
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
const digest = sdk.cosmosAuthSignBytes({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to: owner, amount: "1uqor", nonce });
const signature = ed25519.sign(digest, seed);
const msg = sdk.executeCosmosMsg({ relayer: owner, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to: owner, amount: "1uqor", nonce });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
console.log(JSON.stringify({ label: "NATIVE lane ed25519 send 1uqor", nonce: String(nonce), code: res.code, txhash: res.txhash, log: res.code ? res.log : undefined, failed: failed.map((f) => f.attrs) }));
