// EVM lane, simplest case: ed25519 "evm" authenticator sends 1 uqor worth of wei (1e12) to the owner's 0x address, empty data.
import fs from "node:fs";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ed25519 } from "@noble/curves/ed25519";
const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const to = keys.evm; // 0x form of the owner
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
const gasLimit = 21000;
const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to, value: "1000000000000", data: new Uint8Array(0), nonce, gasLimit });
const signature = ed25519.sign(digest, seed);
const msg = sdk.executeEvmMsg({ relayer: keys.cosmos, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to, value: "1000000000000", data: new Uint8Array(0), gasLimit, nonce });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
console.log(JSON.stringify({ label: "EVM lane ed25519 value-only 1e12 wei", nonce: String(nonce), to, code: res.code, txhash: res.txhash, log: res.code ? res.log : undefined, failed: failed.map((f) => f.attrs), gasUsed: res.gasUsed }));
