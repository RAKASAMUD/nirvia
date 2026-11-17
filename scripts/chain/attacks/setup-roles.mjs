// Peran uji Task 16: merchant, buyer, agent (EOA untuk uji kontrak). Idempoten: aman dijalankan ulang.
// Kunci disimpan di .env.local (gitignored) dan tidak pernah dicetak. Hanya alamat publik dan tx hash yang tampil.
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, saveEnv, keyBundle, sendEth, CHAIN_ID, REST, UA } from "../lib/chain.mjs";
import { ownerKeys, record } from "../lib/agent.mjs";
import { MSG_CONVERT_COIN_TYPE, encodeMsgConvertCoin } from "./convert-type.mjs";

const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
const FUSD_DENOM = `erc20:${FUSD}`;
const ROLES = [
  { name: "MERCHANT", fund: "150000000" },
  { name: "BUYER", fund: "80000000" },
  { name: "AGENTEOA", fund: "150000000" },
  { name: "MERCHANT2", fund: "0" },
];

const uqorOf = async (addr) => {
  const j = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${addr}`, { headers: UA })).json();
  return BigInt(j.balances.find((b) => b.denom === "uqor")?.amount ?? "0");
};
const fusdBankOf = async (addr) => {
  const j = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${addr}`, { headers: UA })).json();
  return BigInt(j.balances.find((b) => b.denom === FUSD_DENOM)?.amount ?? "0");
};
const pqcRegistered = async (qor) => (await (await fetch(`${REST}/qorechain/pqc/v1/account/${qor}`, { headers: UA })).json()).found === true;

const owner = ownerKeys();
const out = {};

for (const r of ROLES) {
  let env = readEnv();
  if (!env[`${r.name}_PRIVATE_KEY`]) saveEnv(`${r.name}_PRIVATE_KEY`, "0x" + crypto.randomBytes(32).toString("hex"));
  if (!env[`${r.name}_PQC_SEED`]) saveEnv(`${r.name}_PQC_SEED`, crypto.randomBytes(32).toString("hex"));
  env = readEnv();
  const keys = keyBundle({ privateKeyHex: env[`${r.name}_PRIVATE_KEY`], pqcSeedHex: env[`${r.name}_PQC_SEED`] });
  out[r.name] = { evm: keys.evm, cosmos: keys.cosmos };

  // 1. Gas uqor dari owner (2 QOR per peran, bila saldo di bawah 1 QOR).
  if ((await uqorOf(keys.cosmos)) < 1000000n) {
    const fund = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: keys.cosmos, amount: [{ denom: "uqor", amount: "2000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
    record({ label: `danai gas ${r.name}`, txhash: fund.txhash, code: fund.code });
    console.log(r.name, "gas", fund.code, fund.txhash);
  }

  // 2. Daftarkan kunci ML-DSA (sekali). Tanda tangan klasik, sama dengan relayer-setup.mjs.
  if (!(await pqcRegistered(keys.cosmos))) {
    const ecdsaPubkey = Buffer.from(keys.publicKey.slice(2), "hex");
    const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: keys.cosmos, keypair: keys.pqc });
    const msg = sdk.buildRegisterPqcKeyMsg(keys.cosmos, { pqcKeypair: keys.pqc, ecdsaPubkey, proofOfPossession });
    const reg = await sendEth({ keys, messages: [msg], signMode: "classical", gasLimit: 400000 });
    record({ label: `daftarkan ML-DSA ${r.name}`, txhash: reg.txhash, code: reg.code });
    console.log(r.name, "pqc", reg.code, reg.txhash);
  }
}

// 3. fUSD: konversi dari saldo bank owner ke saldo EVM tiap peran (MsgConvertCoin), hanya bila saldo EVM peran masih kurang.
for (const r of ROLES) {
  const evm = out[r.name].evm;
  const j = await (await fetch(`https://evm-testnet.qore.host`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: FUSD, data: "0x70a08231" + evm.slice(2).padStart(64, "0") }, "latest"] }) })).json();
  const evmBal = BigInt(j.result ?? "0x0");
  if (evmBal >= BigInt(r.fund)) continue;
  const amount = (BigInt(r.fund) - evmBal).toString();
  if ((await fusdBankOf(owner.cosmos)) < BigInt(amount)) throw new Error("saldo bank owner tidak cukup untuk konversi");
  const conv = await sendEth({ keys: owner, messages: [{ typeUrl: MSG_CONVERT_COIN_TYPE, value: encodeMsgConvertCoin({ coin: { denom: FUSD_DENOM, amount }, receiver: evm, sender: owner.cosmos }) }], signMode: "hybrid", gasLimit: 500000 });
  record({ label: `konversi fUSD ke EVM ${r.name}`, txhash: conv.txhash, code: conv.code, amount });
  console.log(r.name, "convert", amount, conv.code, conv.txhash);
}

console.log(JSON.stringify(out, null, 1));
