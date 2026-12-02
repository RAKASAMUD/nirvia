import { createWalletClient, custom, type Abi, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";

// Wallet EVM yang disuntikkan browser (mis. MetaMask). Kunci EVM tidak pernah ada di aplikasi.
type Eth = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

function injected(): Eth {
  const eth = (globalThis as { ethereum?: Eth }).ethereum;
  if (!eth) throw new Error("NO_WALLET");
  return eth;
}

export async function connectWallet(): Promise<Hex> {
  const accounts = (await injected().request({ method: "eth_requestAccounts" })) as Hex[];
  return accounts[0];
}

// Pindahkan wallet ke QoreChain testnet (9800). Kalau jaringannya belum ada di wallet (error 4902), tambahkan dulu.
export async function ensureChain(): Promise<void> {
  const eth = injected();
  const chainId = "0x" + qorechainTestnet.id.toString(16);
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    const code = (e as { code?: number }).code;
    if (code !== 4902 && code !== -32603) throw e;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId,
        chainName: qorechainTestnet.name,
        nativeCurrency: qorechainTestnet.nativeCurrency,
        rpcUrls: qorechainTestnet.rpcUrls.default.http,
      }],
    });
  }
}

export function hasWallet(): boolean {
  return !!(globalThis as { ethereum?: Eth }).ethereum;
}

// Baca tanpa memunculkan popup: akun yang sudah diizinkan situs ini, dan chain saat ini.
export async function readAccounts(): Promise<Hex | null> {
  if (!hasWallet()) return null;
  const accounts = (await injected().request({ method: "eth_accounts" })) as Hex[];
  return accounts[0] ?? null;
}

export async function readChainId(): Promise<string | null> {
  if (!hasWallet()) return null;
  return ((await injected().request({ method: "eth_chainId" })) as string) ?? null;
}

// Dengarkan ganti akun, ganti chain, dan putus. Mengembalikan fungsi untuk berhenti mendengar.
export function subscribeWallet(h: {
  onAccounts: (accounts: Hex[]) => void;
  onChain: (chainId: string) => void;
}): () => void {
  const eth = (globalThis as { ethereum?: Eth & { on?: (e: string, f: (...a: unknown[]) => void) => void; removeListener?: (e: string, f: (...a: unknown[]) => void) => void } }).ethereum;
  if (!eth?.on || !eth.removeListener) return () => undefined;
  const onAcc = (a: unknown) => h.onAccounts(Array.isArray(a) ? (a as Hex[]) : []);
  const onCh = (c: unknown) => h.onChain(String(c));
  const onDc = () => h.onAccounts([]);
  eth.on("accountsChanged", onAcc);
  eth.on("chainChanged", onCh);
  eth.on("disconnect", onDc);
  return () => {
    eth.removeListener?.("accountsChanged", onAcc);
    eth.removeListener?.("chainChanged", onCh);
    eth.removeListener?.("disconnect", onDc);
  };
}

export async function sendViaWallet(p: {
  account: Hex;
  address: Hex;
  abi: Abi;
  functionName: string;
  args: unknown[];
}): Promise<Hex> {
  const wallet = createWalletClient({ account: p.account, chain: qorechainTestnet, transport: custom(injected() as never) });
  return wallet.writeContract({ address: p.address, abi: p.abi, functionName: p.functionName, args: p.args } as never);
}
