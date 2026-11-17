// Daftarkan merchant dan agent EOA di registry: approve bond, lalu registerMerchant / registerAgent.
import { readEnv, keyBundle } from "../lib/chain.mjs";
import { deployed, FUSD, artifact, erc20Abi, pub, sendTx, walletFor, hashOf } from "./evm.mjs";
import { record } from "../lib/agent.mjs";
import { ensureWindow } from "./window.mjs";

const REG = deployed.NirviaRegistry;
const registryAbi = artifact("NirviaRegistry");
const minBond = await pub.readContract({ address: REG, abi: registryAbi, functionName: "minBond" });
const env = readEnv();
const out = {};
for (const [role, fn, handleName] of [["MERCHANT", "registerMerchant", "toko-uji"], ["AGENTEOA", "registerAgent", "agent-eoa-uji"]]) {
  const { address } = walletFor(role);
  const k = keyBundle({ privateKeyHex: env[`${role}_PRIVATE_KEY`], pqcSeedHex: env[`${role}_PQC_SEED`] });
  const handle = hashOf(handleName);
  const kemKeyRef = hashOf(k.publicKey);
  if (await pub.readContract({ address: REG, abi: registryAbi, functionName: "isActive", args: [address] })) {
    out[role] = { address, skipped: "sudah aktif" };
    continue;
  }
  const win = await ensureWindow(role, { maxTxs: 12 });
  if (win.opened) record({ label: "buka EVM window " + role, txhash: win.txhash, code: 0 });
  const a = await sendTx(role, { address: FUSD, abi: erc20Abi, functionName: "approve", args: [REG, minBond] });
  record({ label: `approve bond ${role}`, txhash: a.hash, status: a.status, block: a.block });
  const r = await sendTx(role, { address: REG, abi: registryAbi, functionName: fn, args: [handle, kemKeyRef, minBond] });
  record({ label: `${fn} ${role}`, txhash: r.hash, status: r.status, block: r.block });
  out[role] = { address, approve: { hash: a.hash, status: a.status }, register: { hash: r.hash, status: r.status } };
  console.log(role, fn, r.status, r.hash);
}
console.log(JSON.stringify(out, null, 1));
