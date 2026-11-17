// Shared helpers for spikes S1 and S3 (testnet qorechain-diana). Spike code only.
// Secrets are read from ../../.env.local at runtime and never printed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import * as sdk from "@qorechain/sdk";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ENV_PATH = path.resolve(here, "..", "..", "..", ".env.local");
export const CHAIN_ID = "qorechain-diana";
export const REST = "https://api-testnet.qore.host";
export const RPC = "https://rpc-testnet.qore.host";
export const EVM_RPC = "https://evm-testnet.qore.host";
export const UA = { "user-agent": "nirvia-spike/0.1" };

export function readEnv() {
  const env = {};
  for (const line of fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

// Append a secret to .env.local without echoing it.
export function saveEnv(key, value) {
  const cur = fs.readFileSync(ENV_PATH, "utf8");
  if (new RegExp(`^${key}=`, "m").test(cur)) throw new Error(`${key} already set`);
  const sep = cur.length && !cur.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(ENV_PATH, `${sep}${key}=${value}\n`);
}

const hex = (u8) => Buffer.from(u8).toString("hex");
const unhex = (s) => new Uint8Array(Buffer.from(s.replace(/^0x/, ""), "hex"));
export { hex, unhex };

// Build the signing key bundle for an eth-native account from its private key and PQC seed.
export function keyBundle({ privateKeyHex, pqcSeedHex }) {
  const pk = unhex(privateKeyHex);
  const publicKey = secp256k1.getPublicKey(pk, true); // 33-byte compressed
  const addr20 = ethAddress20(publicKey);
  const pqc = sdk.generatePqcKeypair(unhex(pqcSeedHex));
  return {
    privateKey: "0x" + hex(pk),
    publicKey: "0x" + hex(publicKey),
    pqc,
    ...sdk.addressesFrom20(addr20), // { addressBytes, cosmos (qor1), evm (0x), svm }
  };
}

// keccak256(uncompressed pubkey[1:])[12:]: the 20-byte eth-native address.
export function ethAddress20(compressedPub) {
  const uncompressed = secp256k1.ProjectivePoint.fromHex(compressedPub).toRawBytes(false);
  return keccak_256(uncompressed.slice(1)).slice(12);
}

export async function getAccount(qor) {
  const r = await fetch(`${REST}/cosmos/auth/v1beta1/accounts/${qor}`, { headers: UA });
  const j = await r.json();
  const a = j.account;
  if (!a) throw new Error("account not found on chain: " + qor);
  return { accountNumber: BigInt(a.account_number), sequence: BigInt(a.sequence) };
}

export async function broadcastAndWait(txRawBytes) {
  const b64 = Buffer.from(txRawBytes).toString("base64");
  const r = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json", ...UA },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "broadcast_tx_sync", params: { tx: b64 } }),
  });
  const j = await r.json();
  if (j.error) throw new Error("broadcast error: " + JSON.stringify(j.error).slice(0, 400));
  const check = j.result;
  if (check.code !== 0) return { stage: "checktx", code: check.code, codespace: check.codespace, log: String(check.log || "").slice(0, 600), txhash: check.hash };
  // Poll REST until the tx is in a block.
  for (let i = 0; i < 60; i++) {
    await new Promise((res) => setTimeout(res, 1500));
    const q = await fetch(`${REST}/cosmos/tx/v1beta1/txs/${check.hash}`, { headers: UA });
    if (q.status !== 200) continue;
    const t = (await q.json()).tx_response;
    if (!t) continue;
    return {
      stage: "delivered", code: Number(t.code), codespace: t.codespace, txhash: t.txhash, height: t.height,
      gasUsed: t.gas_used, gasWanted: t.gas_wanted, log: String(t.raw_log || "").slice(0, 600),
      events: (t.events || []).filter((e) => /abstract|pqc|execution|wasm|transfer|message/.test(e.type)).map((e) => ({ type: e.type, attrs: Object.fromEntries((e.attributes || []).map((a) => [a.key, a.value])) })),
      data: t.data || "",
    };
  }
  return { stage: "timeout", txhash: check.hash };
}

// Sign + broadcast a list of messages from an eth-native account.
// signMode: "classical" (bootstrap MsgRegisterPQCKeyV2 only) or "hybrid" (everything else).
export async function sendEth({ keys, messages, signMode = "hybrid", gasLimit = 400000, feeUqor, memo = "" }) {
  const qor = keys.cosmos;
  const { accountNumber, sequence } = await getAccount(qor);
  const signer = new sdk.EthNativeSigner(keys, { signMode, rest: REST });
  // Pesan yang sudah di-encode (mis. MsgConvertCoin) dilewatkan apa adanya. Sisanya lewat registry SDK.
  const baseEncode = signer.encode;
  signer.encode = (m) => (ArrayBuffer.isView(m.value) ? { typeUrl: m.typeUrl, value: m.value } : baseEncode(m));
  const signBytesVersion = await signer.resolveSignBytesVersion(CHAIN_ID);
  const fee = { amount: [{ denom: "uqor", amount: String(feeUqor ?? Math.ceil(gasLimit * 0.1 * 1.2) + 1) }], gas: String(gasLimit) };
  const registry = sdk.qorechainRegistry;
  const signed = signer.sign({
    account: keys,
    chainId: CHAIN_ID,
    accountNumber,
    sequence,
    messages,
    fee,
    memo,
    signBytesVersion,
    encodeMessage: (m) => (ArrayBuffer.isView(m.value) ? { typeUrl: m.typeUrl, value: m.value } : registry.encodeAsAny(m)),
  });
  const res = await broadcastAndWait(signed.txRawBytes);
  return { ...res, signBytesVersion, sequenceUsed: String(sequence), signMode };
}
