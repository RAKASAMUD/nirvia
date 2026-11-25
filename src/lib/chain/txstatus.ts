import { classifyTx } from "@/lib/relay/classify";

// Status tx dari wallet. Sukses hanya kalau receipt status 1 (lewat classifyTx). Error RPC = failed, tidak pernah ok.
export type TxState = "pending" | "ok" | "failed";
export type TxOutcome = { state: Exclude<TxState, "pending">; reason: string };

type Waiter = { waitForTransactionReceipt: (p: { hash: `0x${string}` }) => Promise<{ status: string }> };

export async function txOutcome(client: Waiter, hash: `0x${string}`): Promise<TxOutcome> {
  try {
    const receipt = await client.waitForTransactionReceipt({ hash });
    const c = classifyTx({ code: 0, events: [], receiptStatus: receipt.status === "success" ? 1 : 0 });
    return { state: c.ok ? "ok" : "failed", reason: c.reason };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    return { state: "failed", reason: `failed to read receipt: ${msg}` };
  }
}

// Format fUSD untuk tampilan: koma ribuan, titik desimal, dibulatkan ke 2 desimal (setengah naik), nol di belakang dibuang.
// Nilai yang bukan nol tapi lebih kecil dari 0.005 ditulis "<0.01". Angka mentah 6 desimal tetap ada di kode, kontrak, dan detail teknis.
export function fmtFusd(units: bigint): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const cents = (abs + 5000n) / 10000n;
  if (cents === 0n && abs > 0n) return "<0.01 fUSD";
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (cents % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""} fUSD`;
}

// Angka saja tanpa satuan, untuk tampilan yang menulis "fUSD" di sebelahnya.
export function fmtFusdNumber(units: bigint): string {
  return fmtFusd(units).replace(/ fUSD$/, "");
}
