// Validasi jalur burner (D15 diperluas, koordinator msg_8f2e140a411b): buka jendela EVM sempit lalu approve.
// Kunci burner dibuat di memori dan tidak dicetak. Hasil mentah ke docs/evidence/burner-window.json.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { createWalletClient, createPublicClient, http, parseAbi, encodeFunctionData, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST, UA, EVM_RPC } from "../lib/chain.mjs";
import { deployed, FUSD } from "./evm.mjs";
const ESCROW = deployed.NirviaEscrow;
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const env = readEnv();
const owner = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const pkHex = "0x" + crypto.randomBytes(32).toString("hex");
const seedHex = crypto.randomBytes(32).toString("hex");
const keys = keyBundle({ privateKeyHex: pkHex, pqcSeedHex: seedHex });
const account = privateKeyToAccount(pkHex);
const chain = { id: 9800, name: "qorechain-testnet", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: [EVM_RPC] } } };
const pub = createPublicClient({ chain, transport: http(EVM_RPC) });
const wallet = createWalletClient({ account, chain, transport: http(EVM_RPC) });
const steps = [];
const log = (s) => { steps.push(s); console.log(JSON.stringify(s)); };

// 1. Dana gas dari owner (bank MsgSend)
const fund = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: keys.cosmos, amount: [{ denom: "uqor", amount: "3000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
log({ step: "fund-gas", code: fund.code, txhash: fund.txhash });

// 2. Daftarkan ML-DSA burner (klasik, pembuktian kepemilikan)
const ecdsaPubkey = Buffer.from(keys.publicKey.slice(2), "hex");
const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: keys.cosmos, keypair: keys.pqc });
const reg = await sendEth({ keys, messages: [sdk.buildRegisterPqcKeyMsg(keys.cosmos, { pqcKeypair: keys.pqc, ecdsaPubkey, proofOfPossession })], signMode: "classical", gasLimit: 400000 });
log({ step: "register-pqc", code: reg.code, txhash: reg.txhash });

// 3. Buka jendela: sempit. Target hanya fUSD, nilai 0, 1 tx, 300 blok.
const win = await sendEth({ keys, messages: [sdk.msg.pqc.openEvmWindow({ sender: keys.cosmos, blocks: "300", maxTxs: "1", maxValue: "100000", nativeOnly: false, allowedTargets: [FUSD] })], signMode: "hybrid", gasLimit: 400000 });
log({ step: "open-window", code: win.code, txhash: win.txhash, log: win.log?.slice(0, 200) });
const restWin = await (await fetch(`${REST}/qorechain/pqc/v1/evm_window/${keys.cosmos}`, { headers: UA })).json();
log({ step: "window-rest-after-open", window: restWin });

// 4. Approve pertama dari burner (EVM)
const erc20 = parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]);
const amount = 100000000n;
async function tryApprove(label) {
  try {
    const hash = await wallet.writeContract({ address: FUSD, abi: erc20, functionName: "approve", args: [ESCROW, amount], gas: 300000n });
    const r = await pub.waitForTransactionReceipt({ hash });
    log({ step: label, txhash: hash, status: r.status });
    return r.status;
  } catch (e) {
    log({ step: label, error: String(e.shortMessage ?? e.message).slice(0, 220), details: String(e.details ?? "").slice(0, 300), cause: String(e.cause?.message ?? e.cause ?? "").slice(0, 300) });
    return "error";
  }
}
await tryApprove("approve-1");
await tryApprove("approve-2-expect-blocked");
const restAfter = await (await fetch(`${REST}/qorechain/pqc/v1/evm_window/${keys.cosmos}`, { headers: UA })).json();
log({ step: "window-rest-after-approves", window: restAfter });

const out = path.join(repo, "docs", "evidence", "burner-window.json");
fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), burnerEvm: account.address, burnerCosmos: keys.cosmos, fusd: FUSD, escrow: ESCROW, steps }, null, 2) + "\n");
console.log("saved", out);
