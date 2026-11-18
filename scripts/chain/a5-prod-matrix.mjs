// A5 terhadap escrow PRODUKSI (setelah set-prod-rule.mjs). Tiga baris, sama seperti a5-matrix.mjs:
// (a) selector di luar allowlist pada escrow produksi (approve), (b) transfer fUSD produksi (kontrak tidak di-allow),
// (c) kontrol: openOrder pada escrow produksi dengan argumen dummy, diharapkan sampai EVM lalu revert.
// Setiap baris: tx hash, code, outcome, dan delta saldo fUSD agent dan owner. Ditulis ke out/a5-prod.jsonl.
import fs from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { encodeFunctionData, getAddress } from "viem";
import { readEnv } from "./lib/chain.mjs";
import { pub } from "./lib/evm.mjs";
import { executeAsAgent, X_QOR } from "./lib/agent.mjs";

const deployed = JSON.parse(fs.readFileSync(new URL("../../deployments/qorechain-diana.json", import.meta.url), "utf8"));
const ESCROW = getAddress(deployed.contracts.NirviaEscrow);
const FUSD = getAddress(deployed.fusd ?? deployed.contracts.FUSD ?? "0x97143B771D34ddb9130b807b135Ae675A5a963CA");
const abi = JSON.parse(fs.readFileSync(new URL("../../contracts/out/NirviaEscrow.sol/NirviaEscrow.json", import.meta.url), "utf8")).abi;
const erc20 = [
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
];
const AGENT_EVM = "0xd5c58fe499000f5f03bd74b6997c2f6b7279fd13";
const OWNER_EVM = privateKeyToAccount(readEnv().DEPLOYER_PRIVATE_KEY).address;
const bal = (who) => pub.readContract({ address: FUSD, abi: erc20, functionName: "balanceOf", args: [who] });
const outFile = new URL("./out/a5-prod.jsonl", import.meta.url);
fs.mkdirSync(new URL("./out/", import.meta.url), { recursive: true });

async function run(label, to, data, signedGas) {
  const aB = await bal(AGENT_EVM), oB = await bal(OWNER_EVM);
  const row = await executeAsAgent({ label, to, data, signedGas });
  const aA = await bal(AGENT_EVM), oA = await bal(OWNER_EVM);
  row.balance = { agentDelta: (aA - aB).toString(), ownerDelta: (oA - oB).toString() };
  row.allowlistedContract = to;
  fs.appendFileSync(outFile, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n");
  console.log(JSON.stringify(row));
}

await run("(a) selector di luar allowlist pada ESCROW produksi (approve)", ESCROW,
  encodeFunctionData({ abi: erc20, functionName: "approve", args: [OWNER_EVM, 1n] }), 150000);
await run("(b) transfer fUSD produksi (kontrak tidak di-allow)", FUSD,
  encodeFunctionData({ abi: erc20, functionName: "transfer", args: [OWNER_EVM, 1n] }), 150000);
const oo = abi.find((i) => i.type === "function" && i.name === "openOrder");
await run("(c) kontrol: openOrder ESCROW produksi (di-allow), argumen dummy", ESCROW,
  encodeFunctionData({ abi: oo ? [oo] : abi, functionName: "openOrder", args: ["0x", "0x", "0x", "0x", "0x"] }), 900000);
