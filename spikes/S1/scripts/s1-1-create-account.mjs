// S1 step 1: create an abstract account owned by the owner key, then look up its address.
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import * as sdk from "@qorechain/sdk";
import { readEnv, saveEnv, keyBundle, sendEth, REST, UA } from "../lib/chain.mjs";
import fs from "node:fs";

const env0 = readEnv();
if (!env0.AGENT_PRIVATE_KEY) saveEnv("AGENT_PRIVATE_KEY", generatePrivateKey()); // spike-only agent key
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY);
console.log("agent (EVM, public):", agent.address);

const msg = sdk.msg.abstractaccount.createAbstractAccount({ owner: keys.cosmos, accountType: "session_based" });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 500000 });
console.log(JSON.stringify(res, null, 2));
// Find the new account's address from the tx events or the accounts list.
const addrFromEvt = (res.events || []).flatMap((e) => Object.values(e.attrs)).find((v) => /^qor1/.test(String(v)));
console.log("address from events:", addrFromEvt || "(none)");
const list = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts`, { headers: UA })).json();
fs.writeFileSync(new URL("../out/accounts-list.json", import.meta.url), JSON.stringify(list, null, 2));
console.log("accounts list keys:", Object.keys(list).join(","), "| count:", (list.accounts || []).length);
