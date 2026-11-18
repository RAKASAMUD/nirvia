// Ubah rule agent-evm: allowed_evm_calls = openOrder di escrow PRODUKSI (deployments/qorechain-diana.json).
// Keputusan koordinator: escrow spike (0x5c81...) dihapus dari allowlist. MsgUpdateSpendingRules mengganti
// SELURUH rule akun, jadi paket ini lengkap (uqor saja, denom_limits kosong). Rule sebelum dan sesudah disimpan mentah.
import fs from "node:fs";
import * as sdk from "@qorechain/sdk";
import { toFunctionSelector, getAddress } from "viem";
import { sendEth, REST, UA } from "./lib/chain.mjs";
import { X_QOR, ownerKeys } from "./lib/agent.mjs";

const deployed = JSON.parse(fs.readFileSync(new URL("../../deployments/qorechain-diana.json", import.meta.url), "utf8"));
const PROD_ESCROW = getAddress(deployed.contracts.NirviaEscrow);
// Selector dari ABI produksi (openOrder(bytes,bytes,bytes,bytes,bytes) = 0x1521e685), bukan dari signature spike.
const prodAbi = JSON.parse(fs.readFileSync(new URL("../../contracts/out/NirviaEscrow.sol/NirviaEscrow.json", import.meta.url), "utf8")).abi;
const openFn = prodAbi.find((i) => i.type === "function" && i.name === "openOrder");
const openSel = toFunctionSelector(`openOrder(${openFn.inputs.map((x) => x.type).join(",")})`);
if (openSel !== "0x1521e685") throw new Error("selector produksi tidak cocok: " + openSel);
const outDir = new URL("./out/", import.meta.url);
const rulesUrl = `${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/spending_rules`;

const before = await (await fetch(rulesUrl, { headers: UA })).text();
fs.writeFileSync(new URL("rules-before-prod-switch-2.json", outDir), before);
console.log("before:", before.slice(0, 400));

const rule = {
  id: "agent-evm",
  enabled: true,
  perTxLimit: "1000000",
  dailyLimit: "2000000",
  allowedDenoms: ["uqor"],
  denomLimits: [],
  allowedEvmCalls: [`${PROD_ESCROW}/${openSel}`],
};
const keys = ownerKeys();
const msg = sdk.msg.abstractaccount.updateSpendingRules({ owner: keys.cosmos, accountAddress: X_QOR, rules: [rule] });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
console.log(JSON.stringify({ code: res.code, txhash: res.txhash, log: String(res.log ?? "").slice(0, 200), prodEscrow: PROD_ESCROW, selector: openSel }));
if (res.code !== 0) process.exit(1);

const after = await (await fetch(rulesUrl, { headers: UA })).text();
fs.writeFileSync(new URL("rules-after-prod-switch-2.json", outDir), after);
console.log("after:", after);
