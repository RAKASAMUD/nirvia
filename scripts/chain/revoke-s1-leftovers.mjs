// Cabut sisa S1 yang masih punya permission evm: agent-s1 dan agent-s1-33 (secp256k1). Pubkey dari snapshot.
import * as sdk from "@qorechain/sdk";
import fs from "node:fs";
import { sendEth, REST, UA } from "./lib/chain.mjs";
import { X_QOR, ownerKeys, record } from "./lib/agent.mjs";
const TARGETS = [
  { label: "agent-s1", pubkey_hex: "6c90122d7ee8ea98daead9dcdf8f1151ebc0ca89" },
  { label: "agent-s1-33", pubkey_hex: "02321643f4afffecec979e5fab54780dce6fa946f4d9e00dfebb792218f40b4bde" },
];
const keys = ownerKeys();
for (const t of TARGETS) {
  const res = await sendEth({ keys, messages: [sdk.msg.abstractaccount.revokeAuthenticator({ owner: keys.cosmos, accountAddress: X_QOR, scheme: "secp256k1", pubkey: Buffer.from(t.pubkey_hex, "hex") })], signMode: "hybrid", gasLimit: 300000 });
  const row = { label: `cabut ${t.label} (sisa S1, permission evm)`, txhash: res.txhash, code: res.code, log: res.log };
  record(row); console.log(JSON.stringify(row));
}
const raw = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/authenticators`, { headers: UA })).text();
fs.writeFileSync(new URL("./out/authenticators-after-s1-revoke.json", import.meta.url), raw);
console.log(raw);
