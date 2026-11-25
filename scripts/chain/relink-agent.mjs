// Tautkan ulang kunci ed25519 agent (permission evm, expiry 6 hari) setelah masa berlaku authenticator habis.
// Rule belanja yang dikirim sama persis dengan prod rule dari set-prod-rule.mjs (uqor saja, openOrder di escrow produksi).
// Kunci dibaca dari .env.local dan tidak dicetak. Output: txhash dan code saja.
import fs from "node:fs";
import { toFunctionSelector, getAddress } from "viem";
import { ed25519 } from "@noble/curves/ed25519";
import * as sdk from "@qorechain/sdk";
import { readEnv, sendEth, CHAIN_ID } from "./lib/chain.mjs";
import { X_QOR, ownerKeys } from "./lib/agent.mjs";

const deployed = JSON.parse(fs.readFileSync(new URL("../../deployments/qorechain-diana.json", import.meta.url), "utf8"));
const PROD_ESCROW = getAddress(deployed.contracts.NirviaEscrow);
const spendingRule = {
  id: "agent-evm", enabled: true, perTxLimit: "1000000", dailyLimit: "2000000", allowedDenoms: ["uqor"], denomLimits: [],
  allowedEvmCalls: [`${PROD_ESCROW}/${toFunctionSelector("openOrder(bytes,bytes,bytes,bytes,bytes)")}`],
};
const env = readEnv();
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = ownerKeys();

const send = async (label, messages) => {
  const r = await sendEth({ keys, messages, signMode: "hybrid", gasLimit: 400000 });
  console.log(JSON.stringify({ step: label, code: r.code, txhash: r.txhash, log: String(r.log ?? "").slice(0, 200) }));
  return r;
};
const link = () => {
  const proof = sdk.signAuthenticatorLinkEd25519({ privateKey: seed, chainId: CHAIN_ID, account: X_QOR });
  const expiryUnix = Math.floor(Date.now() / 1000) + 6 * 24 * 3600;
  return send("link", sdk.linkAuthenticatorMsgs({ owner: keys.cosmos, account: X_QOR, chainId: CHAIN_ID, scheme: proof.scheme, pubkey: proof.pubkey, permissions: ["evm"], expiryUnix, label: "agent-ed25519-relink", possessionProof: proof.possessionProof, spendingRule }));
};

let r = await link();
if (r.code !== 0) {
  // Authenticator lama (kedaluwarsa) masih terdaftar: cabut dulu, lalu tautkan lagi.
  await send("revoke", [sdk.msg.abstractaccount.revokeAuthenticator({ owner: keys.cosmos, accountAddress: X_QOR, scheme: "ed25519", pubkey: pub32 })]);
  r = await link();
}
process.exit(r.code === 0 ? 0 : 1);
