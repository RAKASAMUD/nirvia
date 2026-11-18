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

// Format fUSD (6 desimal) dengan gaya Indonesia: titik ribuan, koma desimal. Deterministik, tanpa ICU.
export function fmtFusd(units: bigint): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = abs / 1000000n;
  const frac = (abs % 1000000n).toString().padStart(6, "0").replace(/0+$/, "");
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${grouped}${frac ? "," + frac : ""} fUSD`;
}

// Angka saja tanpa satuan, untuk tampilan yang menulis "fUSD" di sebelahnya.
export function fmtFusdNumber(units: bigint): string {
  return fmtFusd(units).replace(/ fUSD$/, "");
}
