import { classifyTx } from "./classify";

// Keputusan akhir untuk open-order. Deviasi dicatat di plan dan docs/spike-verification.md:
// receipt EVM tidak tersedia untuk MsgExecuteEVM, jadi status receipt diganti outcome eksekusi abstractaccount
// (execution-ok = 1) dan bukti state di blok tx. Sukses hanya kalau semua cabang lolos.

export type TxOutcome = "execution-ok" | "execution-failed" | "tx-rejected";

export type OpenOrderInput = {
  tx: { code: number; events: string[]; outcome: TxOutcome };
  // Nilai yang diharapkan dari keranjang yang ditandatangani merchant (didekode dari cartMsg).
  expected: { buyer: string; merchant: string; total: bigint };
  // Pembacaan state di blok tx. orderId 0 atau order null = belum terbaca (lag) atau belum ada.
  chain: {
    orderId: bigint;
    order: { buyer: string; merchant: string; total: bigint; state: number } | null;
    escrowDelta: bigint;
  };
};

export type OpenOrderDecision =
  | { status: "ok"; orderId: string; reason: string }
  | { status: "failed"; reason: string }
  | { status: "pending"; reason: string };

const STATE_OPEN = 1;

export function decideOpenOrder(input: OpenOrderInput): OpenOrderDecision {
  const { tx, expected, chain } = input;

  const txCheck = classifyTx({
    code: tx.code,
    events: tx.events,
    receiptStatus: tx.outcome === "execution-ok" ? 1 : 0,
  });
  if (!txCheck.ok) return { status: "failed", reason: `${txCheck.reason}; outcome=${tx.outcome}` };

  if (chain.orderId === 0n || chain.order === null) {
    return { status: "pending", reason: "order belum terbaca di blok tx, coba lagi" };
  }
  const o = chain.order;
  if (o.buyer.toLowerCase() !== expected.buyer.toLowerCase()) {
    return { status: "failed", reason: "buyer di order tidak cocok dengan keranjang" };
  }
  if (o.merchant.toLowerCase() !== expected.merchant.toLowerCase()) {
    return { status: "failed", reason: "merchant di order tidak cocok dengan keranjang" };
  }
  if (o.total !== expected.total) {
    return { status: "failed", reason: "total order tidak cocok dengan keranjang" };
  }
  if (o.state !== STATE_OPEN) {
    return { status: "failed", reason: `state order ${o.state}, seharusnya Open (1)` };
  }
  if (chain.escrowDelta !== expected.total) {
    return { status: "failed", reason: `saldo escrow naik ${chain.escrowDelta}, seharusnya tepat ${expected.total}` };
  }
  return { status: "ok", orderId: chain.orderId.toString(), reason: "sukses: outcome ok, order Open, saldo escrow sesuai" };
}
