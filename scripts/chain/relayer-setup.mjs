// Relayer khusus (fallback D13, keputusan koordinator msg_c488ce7a1a1e).
// Dokumen chain: relayer adalah penandatangan dan pembayar fee tx MsgExecuteEVM. Agent (ed25519 saja, tanpa kunci ML-DSA)
// tidak bisa menandatangani tx Cosmos hybrid, jadi tidak bisa jadi fee payer. Relayer ini TIDAK punya hak atas akun agent,
// dan BUKAN owner/deployer. Kunci disimpan di .env.local (gitignored) dan tidak dicetak.
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { encodeFunctionData } from "viem";
import { readEnv, saveEnv, keyBundle, sendEth, CHAIN_ID, REST, UA } from "./lib/chain.mjs";
import { ESCROW, escrowAbi } from "./lib/evm.mjs";
import { X_QOR, ownerKeys, executeAsAgent, record } from "./lib/agent.mjs";

let env = readEnv();
if (!env.RELAYER_PRIVATE_KEY) saveEnv("RELAYER_PRIVATE_KEY", "0x" + crypto.randomBytes(32).toString("hex"));
if (!env.RELAYER_PQC_SEED) saveEnv("RELAYER_PQC_SEED", crypto.randomBytes(32).toString("hex"));
env = readEnv();
const rk = keyBundle({ privateKeyHex: env.RELAYER_PRIVATE_KEY, pqcSeedHex: env.RELAYER_PQC_SEED });
const relayer = rk.cosmos;
const owner = ownerKeys();
console.log(JSON.stringify({ relayer, relayerEvm: rk.evm }));

const uqor = async (addr) => {
  const j = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${addr}`, { headers: UA })).json();
  return BigInt(j.balances.find((b) => b.denom === "uqor")?.amount ?? "0");
};

// 1. Danai relayer dari owner (hanya untuk fee). 2 QOR cukup untuk beberapa tx.
if ((await uqor(relayer)) < 1000000n) {
  const fund = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: relayer, amount: [{ denom: "uqor", amount: "2000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
  record({ label: "fund relayer 2 QOR dari owner", txhash: fund.txhash, code: fund.code });
  console.log("fund:", fund.code, fund.txhash);
}

// 2. Daftarkan kunci ML-DSA relayer (sekali). Tanda tangan klasik, seperti S1 step1.
const st = await (await fetch(`${REST}/qorechain/pqc/v1/account/${relayer}`, { headers: UA })).json();
if (!st.found) {
  const ecdsaPubkey = Buffer.from(rk.publicKey.slice(2), "hex");
  const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: relayer, keypair: rk.pqc });
  const msg = sdk.buildRegisterPqcKeyMsg(relayer, { pqcKeypair: rk.pqc, ecdsaPubkey, proofOfPossession });
  const reg = await sendEth({ keys: rk, messages: [msg], signMode: "classical", gasLimit: 400000 });
  record({ label: "daftarkan ML-DSA relayer", txhash: reg.txhash, code: reg.code });
  console.log("register pqc:", reg.code, reg.txhash);
}

// 3. Uji: relayer menandatangani dan membayar fee MsgExecuteEVM agent. Ukur saldo uqor relayer dan X_QOR.
const data = encodeFunctionData({
  abi: escrowAbi,
  functionName: "openOrder",
  args: [{ pubkey: "0x", signature: "0x", message: "0x" }, { pubkey: "0x", signature: "0x", message: "0x" }, 1n],
});
const rBefore = await uqor(relayer);
const xBefore = await uqor(X_QOR);
const row = await executeAsAgent({ label: "relayer khusus: openOrder via agent (uji fee payer)", to: ESCROW, data, signedGas: 900000, keys: rk });
const rAfter = await uqor(relayer);
const xAfter = await uqor(X_QOR);
row.feeDeltaRelayer = (rAfter - rBefore).toString();
row.uqorDeltaX = (xAfter - xBefore).toString();
record(row);
console.log(JSON.stringify(row));
