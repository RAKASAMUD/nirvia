// Task 10 Step 1: setup-agent. MsgUpdateSpendingRules mengganti SELURUH rule akun, jadi paket ini selalu lengkap.
// Isi: per_tx dan daily untuk uqor (gas), allowed_evm_calls = openOrder escrow saja.
// Keputusan koordinator (msg_2cb77229bc8b): erc20/fUSD DIHAPUS dari allowed_denoms beserta denom_limits-nya.
// Alasan: linked key yang punya erc20/<token> di allowed_denoms boleh transfer/approve token itu (temuan matriks A5).
// Di produksi agent tidak memindahkan fUSD, escrow menarik dari pembeli.
// Kontrak yang diizinkan masih alamat spike (0x5c81...). Alamat escrow produksi diganti di Task 16.
import * as sdk from "@qorechain/sdk";
import { toFunctionSelector } from "viem";
import { readEnv, keyBundle, sendEth, REST, UA } from "./lib/chain.mjs";
import { ESCROW } from "./lib/evm.mjs";
import { X_QOR, ownerKeys } from "./lib/agent.mjs";

const openSel = toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)");
const rule = {
  id: "agent-evm",
  enabled: true,
  perTxLimit: "1000000",
  dailyLimit: "2000000",
  allowedDenoms: ["uqor"],
  denomLimits: [],
  allowedEvmCalls: [`${ESCROW}/${openSel}`],
};
const keys = ownerKeys();
const msg = sdk.msg.abstractaccount.updateSpendingRules({ owner: keys.cosmos, accountAddress: X_QOR, rules: [rule] });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
console.log(JSON.stringify({ code: res.code, txhash: res.txhash, log: res.log }));
if (res.code !== 0) process.exit(1);

// Baca balik dari REST dan simpan mentah sebagai bukti.
const after = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/spending_rules`, { headers: UA })).text();
const fs = await import("node:fs");
fs.writeFileSync(new URL("./out/rules-after-setup.json", import.meta.url), after);
console.log(after);
