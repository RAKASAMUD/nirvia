// Pastikan akun punya EVM window hidup sebelum tx EVM (T3-a). Jendela dibuka dengan batas sempit (permintaan koordinator: buyer dipersempit).
import { readEnv, keyBundle, sendEth, REST, UA } from "../lib/chain.mjs";
import { openEvmWindowMsg } from "@qorechain/sdk";

export async function ensureWindow(role, { blocks = 1800, maxTxs = 12, maxValue = "5000000" } = {}) {
  const env = readEnv();
  const keys = keyBundle({ privateKeyHex: env[`${role}_PRIVATE_KEY`], pqcSeedHex: env[`${role}_PQC_SEED`] });
  const now = await (await fetch(`${REST}/qorechain/pqc/v1/evm_window/${keys.cosmos}`, { headers: UA })).json();
  if (now.live === true) return { role, opened: false, window: now };
  const open = await sendEth({ keys, messages: [openEvmWindowMsg({ sender: keys.cosmos, blocks, maxTxs, maxValue })], signMode: "hybrid", gasLimit: 400000 });
  if (open.code !== 0) throw new Error(`buka window ${role} gagal: code ${open.code}`);
  return { role, opened: true, txhash: open.txhash, blocks, maxTxs, maxValue };
}
