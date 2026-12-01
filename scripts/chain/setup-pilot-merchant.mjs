// Pilot merchant Nusantara Motor: wallet dikelola tim atas nama merchant (merchant tidak punya wallet sendiri).
// Idempoten. Kunci disimpan di .env.local (gitignored) dan tidak pernah dicetak; hanya alamat publik dan tx hash yang tampil.
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { readEnv, saveEnv, keyBundle, sendEth, CHAIN_ID, REST, UA } from "./lib/chain.mjs";
import { ownerKeys } from "./lib/agent.mjs";
import { MSG_CONVERT_COIN_TYPE, encodeMsgConvertCoin } from "./attacks/convert-type.mjs";
import { pub, deployed, FUSD, artifact, erc20Abi, sendTx, hashOf } from "./attacks/evm.mjs";
import { ensureWindow } from "./attacks/window.mjs";

const ROLE = "NUSANTARA";
const HANDLE = "nusantara-motor";
const FUND_FUSD = 110_000_000n; // bond 100 + cadangan 10 (6 desimal)
const REG = deployed.NirviaRegistry;
const regAbi = artifact("NirviaRegistry");
const log = (o) => console.log(JSON.stringify(o));

const bank = async (addr, denom) => {
  const j = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${addr}`, { headers: UA })).json();
  return BigInt(j.balances.find((b) => b.denom === denom)?.amount ?? "0");
};

let env = readEnv();
if (!env[`${ROLE}_PRIVATE_KEY`]) saveEnv(`${ROLE}_PRIVATE_KEY`, "0x" + crypto.randomBytes(32).toString("hex"));
if (!env[`${ROLE}_PQC_SEED`]) saveEnv(`${ROLE}_PQC_SEED`, crypto.randomBytes(32).toString("hex"));
env = readEnv();
const keys = keyBundle({ privateKeyHex: env[`${ROLE}_PRIVATE_KEY`], pqcSeedHex: env[`${ROLE}_PQC_SEED`] });
const owner = ownerKeys();
log({ role: ROLE, evm: keys.evm, cosmos: keys.cosmos });

// 1. Gas 5 QOR bila saldo < 2 QOR.
if ((await bank(keys.cosmos, "uqor")) < 2_000_000n) {
  const r = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: keys.cosmos, amount: [{ denom: "uqor", amount: "5000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
  log({ step: "gas", code: r.code, txhash: r.txhash });
  if (r.code !== 0) throw new Error("gas gagal");
}

// 2. Daftarkan kunci ML-DSA-87.
const pqc = await (await fetch(`${REST}/qorechain/pqc/v1/account/${keys.cosmos}`, { headers: UA })).json();
if (pqc.found !== true) {
  const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: keys.cosmos, keypair: keys.pqc });
  const msg = sdk.buildRegisterPqcKeyMsg(keys.cosmos, { pqcKeypair: keys.pqc, ecdsaPubkey: Buffer.from(keys.publicKey.slice(2), "hex"), proofOfPossession });
  const r = await sendEth({ keys, messages: [msg], signMode: "classical", gasLimit: 400000 });
  log({ step: "register-pqc", code: r.code, txhash: r.txhash });
  if (r.code !== 0) throw new Error("registrasi PQC gagal");
}

// 3. fUSD dari saldo bank owner ke saldo EVM merchant (MsgConvertCoin).
const active = await pub.readContract({ address: REG, abi: regAbi, functionName: "isActive", args: [keys.evm] });
const evmBal = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [keys.evm] });
if (!active && evmBal < FUND_FUSD) {
  const amount = (FUND_FUSD - evmBal).toString();
  const r = await sendEth({ keys: owner, messages: [{ typeUrl: MSG_CONVERT_COIN_TYPE, value: encodeMsgConvertCoin({ coin: { denom: `erc20:${FUSD}`, amount }, receiver: keys.evm, sender: owner.cosmos }) }], signMode: "hybrid", gasLimit: 500000 });
  log({ step: "fund-fusd", amount, code: r.code, txhash: r.txhash });
  if (r.code !== 0) throw new Error("konversi fUSD gagal");
}

// 4. Bond dan registerMerchant.
if (!active) {
  const win = await ensureWindow(ROLE, { maxTxs: 12 });
  if (win.opened) log({ step: "evm-window", txhash: win.txhash });
  const minBond = await pub.readContract({ address: REG, abi: regAbi, functionName: "minBond" });
  const a = await sendTx(ROLE, { address: FUSD, abi: erc20Abi, functionName: "approve", args: [REG, minBond] });
  log({ step: "approve-bond", hash: a.hash, status: a.status, block: a.block });
  const r = await sendTx(ROLE, { address: REG, abi: regAbi, functionName: "registerMerchant", args: [hashOf(HANDLE), hashOf(keys.publicKey), minBond] });
  log({ step: "registerMerchant", hash: r.hash, status: r.status, block: r.block });
}

log({
  final: {
    evm: keys.evm,
    isActive: await pub.readContract({ address: REG, abi: regAbi, functionName: "isActive", args: [keys.evm] }),
    bond: (await pub.readContract({ address: REG, abi: regAbi, functionName: "bondOf", args: [keys.evm] })).toString(),
  },
});
