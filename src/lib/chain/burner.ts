import { createPublicClient, createWalletClient, http, hexToBytes, bytesToHex, parseAbi, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { secp256k1 } from "@noble/curves/secp256k1";
import { qorechainTestnet } from "@/lib/chain/testnet";

// Wallet burner (D15 diperluas, keputusan koordinator msg_8f2e140a411b). Kunci dibuat di browser dan hanya disimpan di IndexedDB.
// Route server hanya meneruskan REST (allowlist) dan menyiarkan tx yang sudah ditandatangani. Kunci tidak pernah dikirim.
export const CHAIN_ID = "qorechain-diana";
const REST = "https://api-testnet.qore.host";
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

export type BurnerRecord = { evmPk: Hex; pqcSeed: Hex };

export function createBurnerRecord(): BurnerRecord {
  const a = crypto.getRandomValues(new Uint8Array(32));
  const b = crypto.getRandomValues(new Uint8Array(32));
  return { evmPk: bytesToHex(a), pqcSeed: bytesToHex(b) };
}

export async function deriveBurner(rec: BurnerRecord) {
  const sdk = await import("@qorechain/sdk");
  const evm = privateKeyToAccount(rec.evmPk).address as Hex;
  const publicKey = secp256k1.getPublicKey(hexToBytes(rec.evmPk).slice(), true);
  const addr20 = hexToBytes(evm);
  const addrs = sdk.addressesFrom20(addr20);
  const pqc = sdk.generatePqcKeypair(hexToBytes(rec.pqcSeed));
  return {
    evm,
    cosmos: String(addrs.cosmos),
    pqc,
    keys: {
      privateKey: rec.evmPk,
      publicKey: bytesToHex(publicKey),
      pqc,
      ...addrs,
    },
  };
}

// URL REST chain -> path untuk proksi /api/chain/rest. URL lain = null (tidak diteruskan).
export function restPathOf(url: string): string | null {
  return url.startsWith(REST) ? url.slice(REST.length) : null;
}

async function restGet(path: string): Promise<unknown> {
  const r = await fetch(`/api/chain/rest?path=${encodeURIComponent(path)}`);
  if (!r.ok) throw new Error(`REST ${r.status}`);
  return r.json();
}

// Kirim tx Cosmos yang ditandatangani di browser. Akun, tanda tangan, dan siaran lewat proksi.
export async function sendCosmosTx(rec: BurnerRecord, messages: unknown[], signMode: "hybrid" | "classical", gasLimit: number) {
  const sdk = await import("@qorechain/sdk");
  const d = await deriveBurner(rec);
  const acc = (await restGet(`/cosmos/auth/v1beta1/accounts/${d.cosmos}`)) as { account?: { account_number?: string; sequence?: string } };
  if (!acc.account) throw new Error("account not on chain yet: send gas first");
  const fetchImpl = (url: string, init?: RequestInit) => {
    const p = restPathOf(String(url));
    if (!p) return Promise.reject(new Error("URL not allowed"));
    return fetch(`/api/chain/rest?path=${encodeURIComponent(p)}`, init);
  };
  const signer = new sdk.EthNativeSigner(d.keys as never, { signMode, rest: REST, fetch: fetchImpl as never });
  const signBytesVersion = await signer.resolveSignBytesVersion(CHAIN_ID);
  const fee = { amount: [{ denom: "uqor", amount: String(Math.ceil(gasLimit * 0.1 * 1.2) + 1) }], gas: String(gasLimit) };
  const signed = signer.sign({
    account: d.keys as never,
    chainId: CHAIN_ID,
    accountNumber: BigInt(acc.account.account_number ?? "0"),
    sequence: BigInt(acc.account.sequence ?? "0"),
    messages: messages as never,
    fee,
    memo: "",
    signBytesVersion,
  } as never);
  const tx = Buffer.from(signed.txRawBytes).toString("base64");
  const b = await fetch("/api/chain/broadcast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx }) });
  const res = (await b.json()) as { code?: number; hash?: string; log?: string; error?: string };
  if (!b.ok || res.code === undefined) throw new Error(res.error ?? "siaran gagal");
  if (res.code !== 0) return { code: res.code, txhash: res.hash ?? "", log: res.log ?? "" };
  // Tunggu tx masuk blok, lalu baca hasilnya.
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const t = (await restGet(`/cosmos/tx/v1beta1/txs/${res.hash}`)) as { tx_response?: { code?: number; raw_log?: string } };
      if (t.tx_response) return { code: Number(t.tx_response.code ?? 0), txhash: res.hash ?? "", log: String(t.tx_response.raw_log ?? "").slice(0, 300) };
    } catch {
      // belum ada di blok
    }
  }
  return { code: -1, txhash: res.hash ?? "", log: "tx belum terbaca dari chain (timeout)" };
}

export async function registerPqc(rec: BurnerRecord) {
  const sdk = await import("@qorechain/sdk");
  const d = await deriveBurner(rec);
  const proofOfPossession = sdk.signProofOfPossession({ chainId: CHAIN_ID, account: d.cosmos, keypair: d.pqc } as never);
  const ecdsaPubkey = hexToBytes(d.keys.publicKey);
  const msg = sdk.buildRegisterPqcKeyMsg(d.cosmos, { pqcKeypair: d.pqc, ecdsaPubkey, proofOfPossession } as never);
  return sendCosmosTx(rec, [msg], "classical", 400000);
}

// Jendela EVM sempit: hanya kontrak yang disebut, 1 tx per kontrak, batas nilai 0.1 QOR (biaya gas ikut dihitung), 300 blok.
// Default hanya fUSD (approve ke escrow). Sengketa: [fUSD, Court] = approve deposit + openDispute.
export async function openWindow(rec: BurnerRecord, fusd: Hex, extraTargets: Hex[] = []) {
  const sdk = await import("@qorechain/sdk");
  const d = await deriveBurner(rec);
  const targets = [fusd, ...extraTargets];
  const msg = sdk.msg.pqc.openEvmWindow({ sender: d.cosmos, blocks: "300", maxTxs: String(targets.length), maxValue: "100000", nativeOnly: false, allowedTargets: targets } as never);
  return sendCosmosTx(rec, [msg], "hybrid", 400000);
}

export type WindowView = { live: boolean; remainingBlocks: string; remainingTxs: string; remainingValue: string };
// REST mengembalikan snake_case (remaining_blocks, dst). Dipetakan di sini.
export async function readWindow(cosmos: string): Promise<WindowView> {
  const j = (await restGet(`/qorechain/pqc/v1/evm_window/${cosmos}`)) as { live?: boolean; remaining_blocks?: string; remaining_txs?: string; remaining_value?: string };
  return { live: j.live === true, remainingBlocks: j.remaining_blocks ?? "0", remainingTxs: j.remaining_txs ?? "0", remainingValue: j.remaining_value ?? "0" };
}

// Kunci ML-DSA sudah terdaftar? Cara yang sama dengan setup-roles (REST pqc/account).
export async function pqcRegistered(cosmos: string): Promise<boolean> {
  const j = (await restGet(`/qorechain/pqc/v1/account/${cosmos}`)) as { found?: boolean };
  return j.found === true;
}

export async function readGasQor(evm: Hex): Promise<bigint> {
  return client.getBalance({ address: evm });
}

export async function approveFromBurner(rec: BurnerRecord, token: Hex, spender: Hex, amount: bigint): Promise<Hex> {
  const abi = parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]);
  return writeFromBurner(rec, { address: token, abi, functionName: "approve", args: [spender, amount], gas: 300000n });
}

// Tx EVM dari burner. Kontrak tujuan harus ada di allowedTargets jendela EVM yang hidup.
export async function writeFromBurner(rec: BurnerRecord, req: { address: Hex; abi: Abi; functionName: string; args: unknown[]; gas: bigint }): Promise<Hex> {
  const account = privateKeyToAccount(rec.evmPk);
  const wallet = createWalletClient({ account, chain: qorechainTestnet, transport: http() });
  return wallet.writeContract(req as never);
}
