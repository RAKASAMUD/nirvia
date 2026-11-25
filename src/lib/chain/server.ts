// Klien chain untuk server saja (route handler). Port dari scripts/chain/lib/chain.mjs dan agent.mjs yang sudah
// dipakai di testnet. Kunci dibaca dari env server dan tidak pernah dikirim ke klien.
import { secp256k1 } from "@noble/curves/secp256k1";
import { ed25519 } from "@noble/curves/ed25519";
import { keccak_256 } from "@noble/hashes/sha3";
import * as sdk from "@qorechain/sdk";
import { createPublicClient, http, hexToBytes, bytesToHex } from "viem";

export const CHAIN_ID = "qorechain-diana";
export const REST = "https://api-testnet.qore.host";
export const RPC = "https://rpc-testnet.qore.host";
export const EVM_RPC = "https://evm-testnet.qore.host";
const UA = { "user-agent": "nirvia-relay/0.1" };
// Tx gas = gas tertandatangani + overhead. Tanpa selisih ini tx ditolak code 10 (temuan S1 E2-E5).
export const TX_GAS_OVERHEAD = 400000;

export const evmClient = createPublicClient({
  transport: http(EVM_RPC),
  chain: {
    id: 9800,
    name: "qorechain-diana",
    nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
    rpcUrls: { default: { http: [EVM_RPC] } },
  },
});

function unhex(s: string): Uint8Array {
  return hexToBytes(s.startsWith("0x") ? (s as `0x${string}`) : (`0x${s}` as `0x${string}`));
}

export type KeyBundle = ReturnType<typeof keyBundle>;

// Bundel kunci akun eth-native dari kunci privat secp256k1 dan seed ML-DSA.
export function keyBundle(privateKeyHex: string, pqcSeedHex: string) {
  const pk = unhex(privateKeyHex);
  const publicKey = secp256k1.getPublicKey(pk, true);
  const uncompressed = secp256k1.ProjectivePoint.fromHex(publicKey).toRawBytes(false);
  const addr20 = keccak_256(uncompressed.slice(1)).slice(12);
  const pqc = sdk.generatePqcKeypair(unhex(pqcSeedHex));
  return {
    privateKey: ("0x" + bytesToHex(pk).slice(2)) as `0x${string}`, // EthNativeSigner membaca kunci sebagai string hex, bukan bytes
    publicKey: bytesToHex(publicKey), // string hex, sama seperti scripts/chain/lib/chain.mjs
    pqc,
    ...sdk.addressesFrom20(addr20),
  } as const;
}

export type SendResult = {
  stage: "delivered" | "checktx" | "timeout";
  code: number;
  txhash: string;
  height?: string;
  log?: string;
  events: { type: string; attrs: Record<string, string> }[];
};

async function getAccount(qor: string) {
  const r = await fetch(`${REST}/cosmos/auth/v1beta1/accounts/${qor}`, { headers: UA });
  const j = await r.json();
  const a = j.account;
  if (!a) throw new Error("account not found on chain: " + qor);
  return { accountNumber: BigInt(a.account_number), sequence: BigInt(a.sequence) };
}

async function broadcastAndWait(txRaw: Uint8Array): Promise<SendResult> {
  const b64 = Buffer.from(txRaw).toString("base64");
  const r = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json", ...UA },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "broadcast_tx_sync", params: { tx: b64 } }),
  });
  const j = await r.json();
  if (j.error) throw new Error("broadcast error");
  const check = j.result;
  if (check.code !== 0) {
    return { stage: "checktx", code: check.code, txhash: check.hash, log: String(check.log || "").slice(0, 300), events: [] };
  }
  // Tunggu sampai tx masuk blok (poll REST, sampai ~90 detik).
  for (let i = 0; i < 60; i++) {
    await new Promise((res) => setTimeout(res, 1500));
    const q = await fetch(`${REST}/cosmos/tx/v1beta1/txs/${check.hash}`, { headers: UA });
    if (q.status !== 200) continue;
    const t = (await q.json()).tx_response;
    if (!t) continue;
    return {
      stage: "delivered",
      code: Number(t.code),
      txhash: t.txhash,
      height: t.height,
      log: String(t.raw_log || "").slice(0, 300),
      events: (t.events || []).map((e: { type: string; attributes?: { key: string; value: string }[] }) => ({
        type: e.type,
        attrs: Object.fromEntries((e.attributes || []).map((a) => [a.key, a.value])),
      })),
    };
  }
  return { stage: "timeout", code: -1, txhash: check.hash, events: [] };
}

// Tanda tangani dan siarkan daftar pesan dari akun eth-native (penandatangan = relayer). Mode hybrid (ML-DSA).
export async function sendTx(keys: KeyBundle, messages: unknown[], gasLimit: number): Promise<SendResult> {
  const { accountNumber, sequence } = await getAccount(keys.cosmos);
  const signer = new sdk.EthNativeSigner(keys as never, { signMode: "hybrid", rest: REST } as never);
  const signBytesVersion = await signer.resolveSignBytesVersion(CHAIN_ID);
  const signed = signTx(keys, messages, gasLimit, accountNumber, sequence, signBytesVersion);
  return broadcastAndWait(signed.txRawBytes as Uint8Array);
}

// Bagian tanpa jaringan dari sendTx, dipisah supaya bisa dites dengan kunci sekali pakai.
export function signTx(keys: KeyBundle, messages: unknown[], gasLimit: number, accountNumber: string | number | bigint, sequence: string | number | bigint, signBytesVersion: unknown) {
  const signer = new sdk.EthNativeSigner(keys as never, { signMode: "hybrid", rest: REST } as never);
  const fee = { amount: [{ denom: "uqor", amount: String(Math.ceil(gasLimit * 0.1 * 1.2) + 1) }], gas: String(gasLimit) };
  const registry = sdk.qorechainRegistry as unknown as { encodeAsAny: (m: unknown) => unknown };
  return signer.sign({
    account: keys as never,
    chainId: CHAIN_ID,
    accountNumber,
    sequence,
    messages: messages as never,
    fee,
    memo: "",
    signBytesVersion,
    // Pesan yang sudah di-encode (value bytes, mis. MsgExecuteEVM) dilewatkan apa adanya, sama seperti scripts/chain/lib/chain.mjs.
    encodeMessage: (m: { typeUrl: string; value: unknown }) => (ArrayBuffer.isView(m.value) ? { typeUrl: m.typeUrl, value: m.value } : registry.encodeAsAny(m)),
  } as never);
}

// Agent (ed25519, authenticator "evm") mengirim MsgExecuteEVM. Penandatangan tx = relayer (keys).
// Sumber untuk klasifikasi outcome sama dengan matriks A5: event abstractaccount_execution_failed.
export async function executeAsAgent(opts: {
  agentSeedHex: string;
  account: string;
  to: string;
  dataHex: string;
  signedGas: number;
  relayer: KeyBundle;
}): Promise<SendResult> {
  const seed = unhex(opts.agentSeedHex);
  const pub32 = ed25519.getPublicKey(seed);
  const dataBytes = unhex(opts.dataHex);
  const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: opts.account, pubkey: pub32 } as never) as { nonce: bigint }).nonce;
  const digest = sdk.evmAuthSignBytesV2({
    chainId: CHAIN_ID, account: opts.account, pubkey: pub32, to: opts.to, value: "0", data: dataBytes, nonce, gasLimit: opts.signedGas,
  } as never);
  const signature = ed25519.sign(digest as Uint8Array, seed);
  const msg = sdk.executeEvmMsg({
    relayer: opts.relayer.cosmos, account: opts.account, scheme: "ed25519", pubkey: pub32, signature,
    to: opts.to, value: "0", data: dataBytes, gasLimit: opts.signedGas, nonce,
  } as never);
  return sendTx(opts.relayer, [msg], opts.signedGas + TX_GAS_OVERHEAD);
}

export { bytesToHex };
