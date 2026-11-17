import fs from "node:fs";
import { createPublicClient, http, parseAbi } from "viem";
const bc = JSON.parse(fs.readFileSync("../../contracts/broadcast/Deploy.s.sol/9800/run-latest.json", "utf8"));
const pub = createPublicClient({ transport: http("https://evm-testnet.qore.host") });
const created = bc.transactions.filter((t) => t.transactionType === "CREATE").map((t) => ({ name: t.contractName, address: t.contractAddress, hash: t.hash }));
const receipts = {};
for (const c of created) {
  const r = await pub.getTransactionReceipt({ hash: c.hash });
  const code = await pub.getCode({ address: c.address });
  receipts[c.name] = { status: r.status, block: Number(r.blockNumber), hasCode: code !== undefined && code.length > 2 };
}
const reg = Object.fromEntries(created.map((c) => [c.name, c.address]));
const abi = parseAbi([
  "function escrow() view returns (address)", "function court() view returns (address)", "function minBond() view returns (uint256)", "function k() view returns (uint256)", "function token() view returns (address)",
  "function court() view returns (address)",
]);
const regAddr = reg.NirviaRegistry, escAddr = reg.NirviaEscrow, courtAddr = reg.NirviaCourt;
const [rEscrow, rCourt, minBond, k, rToken] = await Promise.all([
  pub.readContract({ address: regAddr, abi, functionName: "escrow" }),
  pub.readContract({ address: regAddr, abi, functionName: "court" }),
  pub.readContract({ address: regAddr, abi, functionName: "minBond" }),
  pub.readContract({ address: regAddr, abi, functionName: "k" }),
  pub.readContract({ address: regAddr, abi, functionName: "token" }),
]);
const eCourt = await pub.readContract({ address: escAddr, abi, functionName: "court" });
const wiring = {
  registryEscrow: rEscrow.toLowerCase() === escAddr.toLowerCase(),
  registryCourt: rCourt.toLowerCase() === courtAddr.toLowerCase(),
  escrowCourt: eCourt.toLowerCase() === courtAddr.toLowerCase(),
  minBond: minBond.toString(), k: k.toString(), token: rToken,
};
const out = { chainId: 9800, network: "qorechain-diana", contracts: reg, txs: Object.fromEntries(created.map((c) => [c.name, c.hash])), receipts, wiring };
fs.mkdirSync("../../deployments", { recursive: true });
fs.writeFileSync("../../deployments/qorechain-diana.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
