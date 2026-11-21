// Logika gerbang wallet dan mode tamu (murni, tanpa React atau jaringan). Tampilan memakai hasil fungsi ini.
// Ini GERBANG UX, bukan keamanan: data Registry publik, dan kontrak tetap yang memutus.
// Fungsi ini murni (tanpa wallet, tanpa jaringan) supaya keputusannya bisa diuji.

export const CHAIN_ID_HEX = "0x2648"; // QoreChain testnet, EVM chain ID 9800

// Merchant demo yang dibaca dalam mode tamu (read only).
export const DEMO_MERCHANT = "0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8";

export function CHAIN_OK(chainId: string | null | undefined): boolean {
  return chainId === CHAIN_ID_HEX;
}

// Hasil baca Registry: isActive, bondOf, minBond, dan pubkeyOf (terisi hanya setelah registerMerchant).
export type RegRead = { active: boolean; bond: bigint; minBond: bigint; pubkey: string };

// Registry tidak punya getter registered/suspended publik. Terdaftar = punya pubkey atau bond.
// Terdaftar tapi tidak aktif = suspended (kontrak hanya men-suspend saat bond turun di bawah minBond).
export type RegStatus = { registered: boolean; suspended: boolean; active: boolean; bond: bigint; minBond: bigint };

export function regStatus(r: RegRead): RegStatus {
  const hasPubkey = r.pubkey.length > 2; // "0x" saja berarti kosong
  const registered = hasPubkey || r.bond > 0n;
  return {
    registered,
    suspended: registered && !r.active,
    active: r.active,
    bond: r.bond,
    minBond: r.minBond,
  };
}

export type GateView = "locked" | "loading" | "error" | "register" | "suspended" | "open";

// Wallet tersambung: harus di chain yang benar. Mode tamu (tanpa wallet): data demo dibaca, chain tidak diperiksa.
// Tanpa wallet dan tanpa tamu: terkunci. Gagal baca = error (tertutup).
export function merchantGate(i: {
  account: string | null;
  chainOk: boolean;
  guest?: boolean;
  reg: RegStatus | "loading" | "error";
}): GateView {
  if (i.account && !i.chainOk) return "locked";
  if (!i.account && !i.guest) return "locked";
  if (i.reg === "loading") return "loading";
  if (i.reg === "error") return "error";
  if (!i.reg.registered) return "register";
  if (i.reg.suspended || !i.reg.active) return "suspended";
  return "open";
}
