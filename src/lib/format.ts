// Format tampilan dan input untuk manusia. Angka mentah tetap dipakai di kode dan kontrak.
const FUSD_DECIMALS = 6;

// "12,5" atau "12.5" -> 12500000n. Lebih dari 6 desimal atau bukan angka = null.
export function parseFusdInput(raw: string): bigint | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (frac.length > FUSD_DECIMALS) return null;
  return BigInt(whole) * 10n ** BigInt(FUSD_DECIMALS) + BigInt((frac + "0".repeat(FUSD_DECIMALS)).slice(0, FUSD_DECIMALS));
}

// Hash panjang disingkat: 10 karakter awal, 8 akhir.
export function shortHex(h: string): string {
  if (h.length <= 22) return h;
  return `${h.slice(0, 10)}…${h.slice(-8)}`;
}

// Unix detik -> tanggal dan jam lokal (bahasa Indonesia).
export function formatUnixLocal(unix: number): string {
  return new Date(unix * 1000).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

// Keranjang dibagikan sebagai parameter ?cart= (base64url dari JSON UTF-8). Tidak ada server yang menyimpannya.
export function encodeCartLink(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCartLink(code: string): unknown | null {
  try {
    const b64 = code.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(code.length / 4) * 4, "=");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
