// Daftarkan wallet RELAYER sebagai agent di NirviaRegistry (keputusan user: relay UI memakai agent EOA terdaftar).
// Idempoten: tiap langkah dilewati kalau sudah terpenuhi. Kunci dibaca dari .env.local dan tidak dicetak.
// Output hanya step, txhash, dan code/status.
import { parseAbi } from "viem";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST, UA } from "./lib/chain.mjs";
import { ownerKeys } from "./lib/agent.mjs";
import { pub, deployed, artifact, FUSD, erc20Abi, sendTx, hashOf } from "./attacks/evm.mjs";
import { ensureWindow } from "./attacks/window.mjs";

const REG = deployed.NirviaRegistry;
const registryAbi = artifact("NirviaRegistry");
const env = readEnv();
const relayer = keyBundle({ privateKeyHex: env.RELAYER_PRIVATE_KEY, pqcSeedHex: env.RELAYER_PQC_SEED });
const log = (o) => console.log(JSON.stringify(o));
const read = (fn, args = []) => pub.readContract({ address: REG, abi: registryAbi, functionName: fn, args });

if (await read("isActive", [relayer.evm])) { log({ step: "done", relayer: relayer.evm, isActive: true, skipped: "sudah aktif" }); process.exit(0); }
const minBond = await read("minBond");

// 1. Gas QOR dari owner bila saldo RELAYER di bawah 3 QOR.
const bank = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${relayer.cosmos}`, { headers: UA })).json();
const uqor = BigInt(bank.balances?.find((b) => b.denom === "uqor")?.amount ?? "0");
if (uqor < 3000000n) {
  const owner = ownerKeys();
  const r = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: relayer.cosmos, amount: [{ denom: "uqor", amount: "4000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
  log({ step: "fund-gas-qor", txhash: r.txhash, code: r.code });
  if (r.code !== 0) process.exit(1);
}

// 2. Kunci ML-DSA RELAYER terdaftar dan possessionProven (daftar bila belum).
const pqc = await (await fetch(`${REST}/qorechain/pqc/v1/account/${relayer.cosmos}`, { headers: UA })).json();
if (pqc.found !== true) {
  const ecdsaPubkey = Buffer.from(relayer.publicKey.slice(2), "hex");
  const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: relayer.cosmos, keypair: relayer.pqc });
  const r = await sendEth({ keys: relayer, messages: [sdk.buildRegisterPqcKeyMsg(relayer.cosmos, { pqcKeypair: relayer.pqc, ecdsaPubkey, proofOfPossession })], signMode: "classical", gasLimit: 400000 });
  log({ step: "register-pqc", txhash: r.txhash, code: r.code });
  if (r.code !== 0) process.exit(1);
}

// 3. Bond fUSD (minBond) dari AGENTEOA bila saldo RELAYER kurang.
const have = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [relayer.evm] });
if (have < minBond) {
  const w = await ensureWindow("AGENTEOA", { maxTxs: 12 });
  if (w.opened) log({ step: "open-window AGENTEOA", txhash: w.txhash });
  const t = await sendTx("AGENTEOA", { address: FUSD, abi: parseAbi(["function transfer(address to,uint256 amount) returns (bool)"]), functionName: "transfer", args: [relayer.evm, minBond - have] });
  log({ step: "fund-bond-fusd (AGENTEOA)", txhash: t.hash, status: t.status, block: t.block });
  if (t.status !== "success") process.exit(1);
}

// 4. approve bond ke Registry, lalu registerAgent dari RELAYER.
const w = await ensureWindow("RELAYER", { maxTxs: 12 });
if (w.opened) log({ step: "open-window RELAYER", txhash: w.txhash });
const a = await sendTx("RELAYER", { address: FUSD, abi: erc20Abi, functionName: "approve", args: [REG, minBond] });
log({ step: "approve-bond", txhash: a.hash, status: a.status, block: a.block });
const r = await sendTx("RELAYER", { address: REG, abi: registryAbi, functionName: "registerAgent", args: [hashOf("nirvia-relayer"), hashOf(relayer.publicKey), minBond] });
log({ step: "registerAgent", txhash: r.hash, status: r.status, block: r.block });

const active = await read("isActive", [relayer.evm]);
log({ step: "done", relayer: relayer.evm, isActive: active });
process.exit(active ? 0 : 1);
