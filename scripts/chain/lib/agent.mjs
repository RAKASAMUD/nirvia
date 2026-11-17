// Helper Task 10: agent (ed25519, authenticator "evm") mengirim MsgExecuteEVM ke testnet qorechain-diana.
// Kunci tidak dicetak. Hasil tiap tx ditulis sebagai baris JSON ke scripts/chain/out/task10-evidence.jsonl.
import fs from "node:fs";
import * as sdk from "@qorechain/sdk";
import { ed25519 } from "@noble/curves/ed25519";
import { hexToBytes } from "viem";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "./chain.mjs";

export const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc"; // abstract account dari S1
// Tx gas harus lebih besar dari gas yang ditandatangani. Tanpa selisih ini tx ditolak code 10 (temuan S1 E2-E5).
export const TX_GAS_OVERHEAD = 400000;

export function ownerKeys() {
  const env = readEnv();
  return keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
}

function agentSeed() {
  return Buffer.from(readEnv().AGENT_ED25519_SEED, "hex");
}

// outcome: tx-rejected (code != 0) | execution-failed (code 0 tapi ada event kegagalan) | execution-ok
// keys = penandatangan tx (relayer). Default: owner (dipakai sebelum relayer khusus ada).
export async function executeAsAgent({ label, to, data, signedGas, keys = ownerKeys() }) {
  const seed = agentSeed();
  const pub32 = ed25519.getPublicKey(seed);
  const dataBytes = hexToBytes(data);
  const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: pub32 })).nonce;
  const digest = sdk.evmAuthSignBytesV2({ chainId: CHAIN_ID, account: X_QOR, pubkey: pub32, to, value: "0", data: dataBytes, nonce, gasLimit: signedGas });
  const signature = ed25519.sign(digest, seed);
  const msg = sdk.executeEvmMsg({ relayer: keys.cosmos, account: X_QOR, scheme: "ed25519", pubkey: pub32, signature, to, value: "0", data: dataBytes, gasLimit: signedGas, nonce });
  const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: signedGas + TX_GAS_OVERHEAD });
  const failed = (res.events || []).filter((e) => e.type === "abstractaccount_execution_failed");
  const outcome = res.code !== 0 ? "tx-rejected" : failed.length ? "execution-failed" : "execution-ok";
  return {
    label,
    nonceUsed: String(nonce),
    txhash: res.txhash,
    code: res.code,
    codespace: res.codespace,
    outcome,
    reason: failed[0] ? failed[0].attrs : undefined,
    rawLog: res.code !== 0 ? res.log : undefined,
  };
}

export function record(row) {
  fs.mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
  fs.appendFileSync(new URL("../out/task10-evidence.jsonl", import.meta.url), JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n");
}
