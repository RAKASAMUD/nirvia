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
    return { status: "pending", reason: "order not yet readable in the tx block, try again" };
  }
  const o = chain.order;
  if (o.buyer.toLowerCase() !== expected.buyer.toLowerCase()) {
    return { status: "failed", reason: "buyer on the order does not match the cart" };
  }
  if (o.merchant.toLowerCase() !== expected.merchant.toLowerCase()) {
    return { status: "failed", reason: "merchant on the order does not match the cart" };
  }
  if (o.total !== expected.total) {
    return { status: "failed", reason: "order total does not match the cart" };
  }
  if (o.state !== STATE_OPEN) {
    return { status: "failed", reason: `order state ${o.state}, expected Open (1)` };
  }
  if (chain.escrowDelta !== expected.total) {
    return { status: "failed", reason: `escrow balance rose by ${chain.escrowDelta}, expected exactly ${expected.total}` };
  }
  return { status: "ok", orderId: chain.orderId.toString(), reason: "success: outcome ok, order Open, escrow balance matches" };
}
