// Step 1: register the owner's ML-DSA-87 key (classical-signed MsgRegisterPQCKeyV2 with proof of possession).
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, saveEnv, keyBundle, sendEth, CHAIN_ID, REST, UA, hex } from "../lib/chain.mjs";

let env = readEnv();
if (!env.PQC_SEED_OWNER) {
  saveEnv("PQC_SEED_OWNER", crypto.randomBytes(32).toString("hex")); // spike secret, stays in .env.local
  env = readEnv();
}
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const qor = keys.cosmos;

const st = await (await fetch(`${REST}/qorechain/pqc/v1/account/${qor}`, { headers: UA })).json();
console.log("pre-status found:", st.found, "| owner:", keys.evm, "| qor:", qor);
if (st.found) {
  console.log("already registered; skipping");
} else {
  const ecdsaPubkey = Buffer.from(keys.publicKey.slice(2), "hex");
  const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: qor, keypair: keys.pqc });
  const msg = sdk.buildRegisterPqcKeyMsg(qor, { pqcKeypair: keys.pqc, ecdsaPubkey, proofOfPossession });
  const res = await sendEth({ keys, messages: [msg], signMode: "classical", gasLimit: 400000 });
  console.log(JSON.stringify(res, null, 2));
}
const after = await (await fetch(`${REST}/qorechain/pqc/v1/account/${qor}`, { headers: UA })).json();
console.log("post-status found:", after.found);
