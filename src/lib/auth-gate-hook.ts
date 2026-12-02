import { useEffect, useState } from "react";
import { createPublicClient, http, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { connectWallet, ensureChain, hasWallet, readAccounts, readChainId, subscribeWallet } from "@/lib/chain/wallet";
import { CHAIN_OK, DEMO_MERCHANT, merchantGate, regStatus, type GateView, type RegStatus } from "@/lib/auth-gate";

// Hook gerbang wallet dan mode tamu. Dipakai dashboard sekarang, dan bisa dipakai halaman /login nanti.
// Sumber data: Registry (publik). Gerbang ini hanya mengatur apa yang ditampilkan; kontrak tetap yang memutus.

const REGISTRY = process.env.NEXT_PUBLIC_REGISTRY as Hex | undefined;
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02" as Hex;

const registryReadAbi = [
  { type: "function", name: "minBond", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "isActive", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "bondOf", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "pubkeyOf", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "bytes" }], stateMutability: "view" },
] as const;

const pqcKeyStatusAbi = [
  {
    type: "function", name: "pqcKeyStatus", stateMutability: "view",
    inputs: [{ name: "who", type: "address" }],
    outputs: [{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }],
  },
] as const;

// Kunci sesi tamu (sessionStorage). Dipakai juga oleh tombol Log out di dashboard.
export const GUEST_KEY = "nirvia.guest";

const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

export type Reg = RegStatus & { possession: boolean };

// Baca Registry untuk satu alamat. Gagal apa pun = error (gerbang tetap tertutup).
export async function readRegistry(addr: Hex): Promise<Reg> {
  if (!REGISTRY) throw new Error("registry not configured");
  const [active, minBond, bond, pubkey, pq] = await Promise.all([
    client.readContract({ address: REGISTRY, abi: registryReadAbi, functionName: "isActive", args: [addr] }),
    client.readContract({ address: REGISTRY, abi: registryReadAbi, functionName: "minBond" }),
    client.readContract({ address: REGISTRY, abi: registryReadAbi, functionName: "bondOf", args: [addr] }),
    client.readContract({ address: REGISTRY, abi: registryReadAbi, functionName: "pubkeyOf", args: [addr] }),
    // Hanya untuk tampilan (PQ key proven). Precompile mati = dianggap belum terbukti.
    client
      .readContract({ address: PQC_KEY_STATUS, abi: pqcKeyStatusAbi, functionName: "pqcKeyStatus", args: [addr] })
      .catch(() => null),
  ]);
  return { ...regStatus({ active, bond, minBond, pubkey }), possession: pq?.[3] === true };
}

export type WalletGate = {
  view: GateView;
  account: Hex | null; // wallet yang tersambung
  guest: boolean; // mode tamu aktif
  readOnly: boolean; // tanpa wallet: aksi tulis nonaktif
  ready: boolean; // cek izin wallet dan sesi tamu awal sudah selesai (sebelum itu, jangan putuskan "tanpa sesi")
  address: Hex | null; // alamat yang dibaca: wallet, atau merchant demo di mode tamu
  reg: Reg | "error" | "loading";
  chainOk: boolean;
  error: string | null; // pesan gagal dari Connect wallet
  connect: () => Promise<void>;
  switchChain: () => Promise<void>;
  continueAsGuest: () => void;
  retry: () => void;
};

export function useMerchantGate(): WalletGate {
  const [account, setAccount] = useState<Hex | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  // Hasil baca Registry disimpan bersama alamatnya, supaya hasil akun lama tidak tampil untuk akun baru.
  const [reg, setReg] = useState<{ account: Hex; value: Reg | "error" } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [guest, setGuest] = useState(false); // mode tamu: sesi tab ini saja (sessionStorage), hilang saat tab ditutup
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chainOk = CHAIN_OK(chainId);
  // Akun yang dibaca: wallet, atau merchant demo di mode tamu.
  const address: Hex | null = account ?? (guest ? DEMO_MERCHANT : null);

  // Auto-reconnect dari izin yang sudah ada (eth_accounts, tanpa popup).
  useEffect(() => {
    let alive = true;
    readAccounts()
      .then((a) => alive && setAccount(a))
      .catch(() => undefined)
      .finally(() => {
        if (!alive) return;
        // Sesi tamu dibaca setelah cek wallet, di callback (bukan sinkron di effect), lalu gerbang dianggap siap.
        try {
          if (sessionStorage.getItem(GUEST_KEY) === "1") setGuest(true);
        } catch {
          /* sessionStorage tidak tersedia: tamu hanya hidup di state */
        }
        setReady(true);
      });
    readChainId().then((c) => alive && setChainId(c)).catch(() => undefined);
    const off = subscribeWallet({
      onAccounts: (accs) => setAccount(accs[0] ?? null),
      onChain: (c) => setChainId(c),
    });
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Cek ulang Registry setiap alamat atau chain berubah (dan saat Try again).
  useEffect(() => {
    if (!address || (account && !chainOk)) return;
    let alive = true;
    readRegistry(address)
      .then((value) => alive && setReg({ account: address, value }))
      .catch(() => alive && setReg({ account: address, value: "error" }));
    return () => {
      alive = false;
    };
  }, [address, account, chainOk, attempt]);

  const current: Reg | "error" | "loading" =
    reg && address && reg.account.toLowerCase() === address.toLowerCase() ? reg.value : "loading";
  const view = merchantGate({ account, chainOk, guest, reg: current });

  async function connect() {
    setError(null);
    if (!hasWallet()) return setError("No wallet found. Install a browser wallet, then reload this page.");
    try {
      const a = await connectWallet();
      setGuest(false);
      try {
        sessionStorage.removeItem(GUEST_KEY);
      } catch {
        /* abaikan */
      }
      setAccount(a);
    } catch {
      return setError("Connection was rejected or failed in the wallet.");
    }
    await switchChain();
  }

  // Minta wallet pindah ke QoreChain testnet. Status chain diperbarui lewat event chainChanged.
  async function switchChain() {
    try {
      await ensureChain();
      setChainId(await readChainId());
    } catch {
      setError("Could not switch network. In your wallet, add QoreChain testnet (chain ID 9800, RPC https://evm-testnet.qore.host).");
    }
  }

  return {
    view,
    account,
    guest,
    readOnly: !account,
    ready,
    address,
    reg: current,
    chainOk,
    error,
    connect,
    switchChain,
    continueAsGuest: () => {
      try {
        sessionStorage.setItem(GUEST_KEY, "1");
      } catch {
        /* abaikan */
      }
      setGuest(true);
    },
    retry: () => setAttempt((n) => n + 1),
  };
}
