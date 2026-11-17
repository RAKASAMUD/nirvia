// S1 step 4: relink the agent key as a 33-byte compressed secp256k1 authenticator (Cosmos-style, per wallet-adapter note),
// with the same bounded rules. The earlier 20-byte EIP-191 link stays on chain but is not used.
import fs from "node:fs";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST, UA } from "../lib/chain.mjs";
import { ESCROW, TOKEN } from "../lib/evm.mjs";
import { secp256k1 } from "@noble/curves/secp256k1";
import { toFunctionSelector } from "viem";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const agentPriv = Buffer.from(env.AGENT_PRIVATE_KEY.replace(/^0x/, ""), "hex");
const agentPub33 = secp256k1.getPublicKey(agentPriv, true);
const proof = sdk.signAuthenticatorLinkSecp256k1({ chainId: CHAIN_ID, account: X_QOR, privateKey: agentPriv });
console.log("proof scheme:", proof.scheme, "pubkey bytes:", proof.pubkey.length, "proof bytes:", proof.possessionProof.length);
const rule = {
  id: "agent-evm",
  enabled: true,
  perTxLimit: "1000000",
  dailyLimit: "2000000",
  allowedDenoms: ["uqor", `erc20/${TOKEN}`],
  denomLimits: [{ denom: `erc20/${TOKEN}`, perTxLimit: "3000000", dailyLimit: "5000000" }],
  allowedEvmCalls: [`${ESCROW}/${toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)")}`, `${TOKEN}/${toFunctionSelector("approve(address,uint256)")}`],
};
const msgs = sdk.linkAuthenticatorMsgs({
  owner, account: X_QOR, chainId: CHAIN_ID,
  scheme: "secp256k1", pubkey: agentPub33, permissions: ["evm"],
  expiryUnix: Math.floor(Date.now() / 1000) + 7 * 24 * 3600, label: "agent-s1-33",
  possessionProof: proof.possessionProof, spendingRule: rule,
});
const res = await sendEth({ keys, messages: msgs, signMode: "hybrid", gasLimit: 600000 });
console.log(JSON.stringify({ code: res.code, txhash: res.txhash, log: res.log, gasUsed: res.gasUsed }));
const nonce = await (await fetch(`${REST}/qorechain/abstractaccount/v1/auth_nonce/${X_QOR}/${Buffer.from(agentPub33).toString("hex")}`, { headers: UA })).json();
console.log("auth_nonce for 33-byte key:", JSON.stringify(nonce));
const st = JSON.parse(fs.readFileSync(new URL("../out/s1-state.json", import.meta.url), "utf8"));
st.relink33 = { txhash: res.txhash, code: res.code, pubkeyHex: Buffer.from(agentPub33).toString("hex") };
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(st, null, 2));
