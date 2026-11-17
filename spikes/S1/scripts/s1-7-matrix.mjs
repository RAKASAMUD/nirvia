// Matrix probe on the EVM lane with the ed25519 authenticator: digest version x account string form.
import fs from "node:fs";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ESCROW, TOKEN, encodeFunctionData, erc20 } from "../lib/evm.mjs";
import { ed25519 } from "@noble/curves/ed25519";
import { getAddress } from "viem";
const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const data = encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, 10000000n] });
const bytesX = (await import("@scure/base")).bech32.fromWords((await import("@scure/base")).bech32.decode(X_QOR, 200).words);
const xEvm = getAddress("0x" + Buffer.from(bytesX).toString("hex"));
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
const out = [];
for (const dv of ["v1", "v2"]) for (const acc of ["qor", "evm"]) {
  const account = acc === "qor" ? X_QOR : xEvm;
  const gasLimit = 150000;
  const digest = dv === "v2"
    ? sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account, pubkey: pub32, to: TOKEN, value: "0", data, nonce, gasLimit })
    : sdk.evmAuthSignBytes({ chainId: CHAIN_ID, account, pubkey: pub32, to: TOKEN, value: "0", data, nonce });
  const signature = ed25519.sign(digest, seed);
  // the message's account field must stay the bech32 canonical account; only the digest's account string changes
  const msg = sdk.executeEvmMsg({ relayer: keys.cosmos, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to: TOKEN, value: "0", data, gasLimit, nonce });
  const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
  const row = { digest: dv, accountInDigest: acc, code: res.code, txhash: res.txhash, log: res.code ? res.log : (res.events || []).filter(e=>e.type==="abstractaccount_execution_failed").map(e=>e.attrs) };
  out.push(row); console.log(JSON.stringify(row));
}
fs.writeFileSync(new URL("../out/s1-matrix.json", import.meta.url), JSON.stringify(out, null, 2));
