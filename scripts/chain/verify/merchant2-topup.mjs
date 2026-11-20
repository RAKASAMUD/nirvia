// Top-up bond MERCHANT2 sebesar 1 unit fUSD mentah (opsi B, batch 9). Dua tx dari wallet MERCHANT2: approve lalu topUpBond.
// Simulasi dulu sebelum kirim. Kunci tidak dicetak. Setelah tx, bondOf dan isActive dibaca lalu dicetak.
import { parseAbi } from "viem";
import { pub, deployed, FUSD, artifact, erc20Abi, walletFor } from "../attacks/evm.mjs";
import { assertChainKey } from "../attacks/tuples.mjs";
import { ensureWindow } from "../attacks/window.mjs";

const ROLE = "MERCHANT2";
const REG = deployed.NirviaRegistry;
const regAbi = artifact("NirviaRegistry");
const topUpAbi = parseAbi(["function topUpBond(uint256 amount) external"]);
const AMOUNT = 1n;

const revertName = (e) => {
  for (let x = e; x; x = x.cause) {
    if (x.data?.errorName) return x.data.errorName;
    if (x.cause?.data?.errorName) return x.cause.data.errorName;
  }
  return (e.shortMessage ?? String(e.message ?? e)).split("\n")[0].slice(0, 160);
};

async function send(label, req) {
  const { wallet, address } = walletFor(ROLE);
  try {
    await pub.simulateContract({ ...req, account: address });
  } catch (e) {
    throw new Error(`simulasi ${label} gagal: ${revertName(e)}`);
  }
  const hash = await wallet.writeContract(req);
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180000 });
  console.log(JSON.stringify({ label, role: ROLE, hash, block: Number(r.blockNumber), status: r.status }));
  if (r.status !== "success") throw new Error(`${label} revert di blok ${r.blockNumber}`);
}

assertChainKey(ROLE);
console.log("window", JSON.stringify(await ensureWindow(ROLE, { maxTxs: 4 })));
const addr = walletFor(ROLE).address;
const before = {
  fusd: (await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [addr] })).toString(),
  bond: (await pub.readContract({ address: REG, abi: regAbi, functionName: "bondOf", args: [addr] })).toString(),
  isActive: await pub.readContract({ address: REG, abi: regAbi, functionName: "isActive", args: [addr] }),
};
console.log("sebelum", JSON.stringify(before));
await send("approve registry 1 unit", { address: FUSD, abi: erc20Abi, functionName: "approve", args: [REG, AMOUNT] });
await send("topUpBond 1 unit", { address: REG, abi: topUpAbi, functionName: "topUpBond", args: [AMOUNT] });
const after = {
  bond: (await pub.readContract({ address: REG, abi: regAbi, functionName: "bondOf", args: [addr] })).toString(),
  isActive: await pub.readContract({ address: REG, abi: regAbi, functionName: "isActive", args: [addr] }),
};
console.log("sesudah", JSON.stringify(after));
