// Step 2: open an unscoped EVM authorisation window (hybrid-signed Native tx) so the owner can deploy and send EVM txs.
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, REST, UA, EVM_RPC } from "../lib/chain.mjs";

const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const qor = keys.cosmos;
const gp = await (await fetch(EVM_RPC, { method: "POST", headers: { "content-type": "application/json", ...UA }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] }) })).json();
console.log("eth_gasPrice (wei):", gp.result, "=", Number(BigInt(gp.result)) / 1e9, "gwei");

const before = await (await fetch(`${REST}/qorechain/pqc/v1/evm_window/${qor}`, { headers: UA })).json();
console.log("window before:", JSON.stringify({ found: before.found, live: before.live }));
const msg = sdk.openEvmWindowMsg({ sender: qor, blocks: 7200, maxTxs: 60, maxValue: "50000000" }); // 50 QOR cap (value + max fee)
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
console.log(JSON.stringify(res, null, 2));
const after = await (await fetch(`${REST}/qorechain/pqc/v1/evm_window/${qor}`, { headers: UA })).json();
console.log("window after:", JSON.stringify(after));
