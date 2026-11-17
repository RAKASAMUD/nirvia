// Pemeriksaan read-only sebelum mengubah rule: status PQC agent, registry, dan rule mentah (dicatat ke docs/evidence).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAbi } from "viem";
import { pub, deployed, FUSD, artifact, erc20Abi } from "../attacks/evm.mjs";
import { REST, UA } from "../lib/chain.mjs";
import { X_QOR } from "../lib/agent.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const AGENT_EVM = "0xd5c58fe499000f5f03bd74b6997c2f6b7279fd13";
const PQC = "0x0000000000000000000000000000000000000a02";
const keyStatusAbi = parseAbi(["function pqcKeyStatus(address) view returns (bool, uint8, bytes, bool)"]);
const ks = await pub.readContract({ address: PQC, abi: keyStatusAbi, functionName: "pqcKeyStatus", args: [AGENT_EVM] });
const pqcAcc = await (await fetch(`${REST}/qorechain/pqc/v1/account/${X_QOR}`, { headers: UA })).text();
const rules = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/spending_rules`, { headers: UA })).text();
const reg = deployed.NirviaRegistry;
const registryAbi = artifact("NirviaRegistry");
const isActive = await pub.readContract({ address: reg, abi: registryAbi, functionName: "isActive", args: [AGENT_EVM] });
const allowance = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "allowance", args: [AGENT_EVM, reg] });
const agentFusd = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [AGENT_EVM] });
const out = {
  agentEvm: AGENT_EVM, agentCosmos: X_QOR,
  pqcKeyStatus: { registered: ks[0], algorithmId: ks[1], pubkeyBytes: (ks[2].length - 2) / 2, possessionProven: ks[3] },
  pqcAccountRawSnippet: pqcAcc.slice(0, 300),
  registryIsActive: isActive, allowanceToRegistry: allowance.toString(), agentFusdBalance: agentFusd.toString(),
  rulesRaw: rules,
};
const dir = path.join(repo, "docs", "evidence");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "agent-register-precheck.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ pqcKeyStatus: out.pqcKeyStatus, registryIsActive: isActive, allowance: out.allowanceToRegistry, agentFusd: out.agentFusdBalance }));
console.log("rules bytes:", rules.length, "pqcAccount bytes:", pqcAcc.length);
