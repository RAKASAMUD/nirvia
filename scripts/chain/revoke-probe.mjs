// Cabut authenticator sisa S1 "probe-send" (permission send). Sisa uji, tidak boleh tertinggal di testnet.
import * as sdk from "@qorechain/sdk";
import { sendEth, REST, UA } from "./lib/chain.mjs";
import { X_QOR, ownerKeys, record } from "./lib/agent.mjs";
const PUB = "0a43dda93d8157035cf9528884c5606d7370b2b56e9950339d809f32bf2e6c7c"; // pubkey_hex dari snapshot
const keys = ownerKeys();
const res = await sendEth({ keys, messages: [sdk.msg.abstractaccount.revokeAuthenticator({ owner: keys.cosmos, accountAddress: X_QOR, scheme: "ed25519", pubkey: Buffer.from(PUB, "hex") })], signMode: "hybrid", gasLimit: 300000 });
const row = { label: "cabut probe-send (sisa S1)", txhash: res.txhash, code: res.code, log: res.log };
record(row); console.log(JSON.stringify(row));
if (res.code !== 0) process.exit(1);
const raw = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/authenticators`, { headers: UA })).text();
const fs = await import("node:fs");
fs.writeFileSync(new URL("./out/authenticators-after-probe-revoke.json", import.meta.url), raw);
console.log(raw);
