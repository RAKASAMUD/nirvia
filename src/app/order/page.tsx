"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createPublicClient, http, parseAbiItem, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { txOutcome, fmtFusd, type TxState } from "@/lib/chain/txstatus";
import { courtAbi, escrowAbi, OUTCOME_LABEL, STATE_LABEL, type OrderView } from "@/lib/chain/order-abi";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const COURT = process.env.NEXT_PUBLIC_COURT as Hex | undefined;
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

// Lapisan yang menolak tiap skenario serangan. Bukti tx ada di docs/evidence/attacks.md.
const LAYERS: [string, string, string][] = [
  ["A1 cart exceeds maxTotal", "Escrow openOrder", "ExceedsMaxTotal"],
  ["A2 merchant not registered", "Escrow openOrder (cart signature check)", "InvalidCartSignature"],
  ["A3 attributes do not match the mandate", "Escrow openOrder", "AttributeMismatch"],
  ["A4 old cart reused", "Escrow openOrder", "IntentMismatch / CartNonceUsed"],
  ["A5 agent key outside the allowlist", "x/abstractaccount (allowed_evm_calls)", "authenticator not permitted"],
  ["A6 order exceeds bond", "Escrow openOrder via registry", "BondBelowRequired"],
  ["A7 merchant does not ship", "Escrow release lalu refundUnshipped", "NotShipped / refund after shipBy"],
  ["A8 false dispute", "Court openDispute", "rejected, deposit goes to merchant"],
  ["A9 cart signed by another key", "Escrow openOrder", "InvalidCartSignature"],
];

type Loaded = { order: OrderView; disputed: boolean; verdict: { outcome: number; fine: bigint } | null };

function OrderPageInner() {
  const search = useSearchParams();
  const [input, setInput] = useState(search.get("id") ?? "");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tx, setTx] = useState<{ hash: Hex; state: TxState; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Membaca order dari chain tanpa mengubah state. Hasilnya diterapkan oleh pemanggil.
  async function readOrder(id: string): Promise<{ error?: string; loaded?: Loaded }> {
    if (!ESCROW || !COURT) return { error: "Escrow or court address is not configured." };
    if (!/^\d+$/.test(id)) return { error: "Order ID must be a number." };
    const orderId = BigInt(id);
    try {
      const order = (await client.readContract({ address: ESCROW, abi: escrowAbi, functionName: "orderOf", args: [orderId] })) as unknown as OrderView;
      if (order.state === 0) return { error: "Order does not exist yet." };
      const disputed = (await client.readContract({ address: COURT, abi: courtAbi, functionName: "disputed", args: [orderId] })) as boolean;
      let verdict: Loaded["verdict"] = null;
      try {
        const logs = await client.getLogs({
          address: COURT,
          event: parseAbiItem("event DisputeResolved(uint256 indexed orderId, uint8 outcome, uint256 fine)"),
          args: { orderId },
          fromBlock: 0n,
        });
        const last = logs[logs.length - 1];
        if (last) verdict = { outcome: Number(last.args.outcome), fine: last.args.fine as bigint };
      } catch {
        verdict = null;
      }
      return { loaded: { order, disputed, verdict } };
    } catch (e) {
      return { error: `Failed to read order: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}` };
    }
  }

  function applyResult(r: { error?: string; loaded?: Loaded }) {
    if (r.error) setError(r.error);
    else if (r.loaded) setLoaded(r.loaded);
  }

  async function load(id: string) {
    setError(null);
    setLoaded(null);
    applyResult(await readOrder(id));
  }

  useEffect(() => {
    const id = search.get("id");
    // Hasil diterapkan di callback promise, bukan sinkron di dalam effect.
    if (id) void readOrder(id).then(applyResult);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onRelease() {
    if (!loaded || !ESCROW) return;
    setBusy(true);
    try {
      const account = await connectWallet();
      const hash = await sendViaWallet({ account, address: ESCROW, abi: escrowAbi, functionName: "release", args: [BigInt(input)] });
      setTx({ hash, state: "pending" });
      const o = await txOutcome(client, hash);
      setTx({ hash, state: o.state, reason: o.reason });
    } catch {
      setError("Release failed or was rejected in the wallet.");
    } finally {
      setBusy(false);
    }
  }

  const o = loaded?.order;
  const stateIdx = o?.state ?? 0;

  return (
    <main className="page">
      <p className="eyebrow">Orders and disputes</p>
      <h1 className="title">Order status</h1>
      <p className="lede">Status is read directly from the escrow and court on chain. This page stores nothing.</p>

      <section className="card" aria-labelledby="look">
        <h2 id="look">Find order</h2>
        <label className="label" htmlFor="oid">Order ID</label>
        <input id="oid" aria-label="Order ID" className="input mono" inputMode="numeric" value={input}
          onChange={(e) => setInput(e.target.value.trim())} placeholder="e.g. 1" />
        <div className="actions">
          <button className="btn btn-primary" onClick={() => load(input)}>View order</button>
        </div>
        {error && <p role="alert" className="notice notice-error">{error}</p>}
      </section>

      {o && loaded && (
        <section className="card" aria-labelledby="st" data-testid="order-card">
          <h2 id="st">Order {input}</h2>
          <p><span className={`chip ${stateIdx === 3 ? "chip-ok" : stateIdx === 4 ? "chip-fail" : "chip-pending"}`} data-testid="order-state">{STATE_LABEL[stateIdx] ?? "unknown"}</span></p>
          <dl className="fields">
            <dt>Buyer</dt><dd><HashValue value={o.buyer} /></dd>
            <dt>Merchant</dt><dd><HashValue value={o.merchant} /></dd>
            <dt>Total</dt><dd className="mono">{fmtFusd(o.total)}</dd>
            <dt>Ship by</dt><dd><LocalTime unix={Number(o.shipBy)} /></dd>
            <dt>Ship claim</dt><dd>{o.shippedAt > 0n ? <LocalTime unix={Number(o.shippedAt)} /> : "none yet"}</dd>
          </dl>

          <h3 className="label" style={{ margin: "8px 0 0" }}>Dispute and verdict</h3>
          {loaded.verdict ? (
            <p className="notice" data-testid="verdict">Court verdict: {OUTCOME_LABEL[loaded.verdict.outcome] ?? "unknown"}. Fine: {fmtFusd(loaded.verdict.fine)}.</p>
          ) : loaded.disputed ? (
            <p className="notice">Dispute recorded. The verdict has not been read from chain yet.</p>
          ) : (
            <p className="notice">No dispute for this order.</p>
          )}

          <div className="actions">
            {stateIdx === 2 && (
              <button className="btn btn-primary" disabled={busy} onClick={onRelease}>Receive funds (release)</button>
            )}
            <button className="btn" disabled title="A dispute needs a signed message. Not yet wired into the UI.">
              Open dispute (not in UI yet)
            </button>
          </div>
          {tx && (
            <div data-testid="release-status">
              <span className={`chip ${tx.state === "ok" ? "chip-ok" : tx.state === "failed" ? "chip-fail" : "chip-pending"}`}>
                {tx.state === "ok" ? "release succeeded" : tx.state === "failed" ? "release failed" : "release pending"}
              </span>
              <p style={{ margin: "4px 0 0" }}><HashValue value={tx.hash} /></p>
              {tx.reason && <p className="notice">{tx.reason}</p>}
            </div>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="layers">
        <h2 id="layers">Layer that rejects each scenario</h2>
        <p className="notice">Each attack A1–A9 is rejected by the layer listed below. Tx evidence is in docs/evidence/attacks.md.</p>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12 }}>
          {LAYERS.map(([s, l, e]) => (
            <li key={s}>
              <div><strong>{s}</strong><br /><span className="notice">Rejected by: {l}</span><br /><span className="notice mono">{e}</span></div>
            </li>
          ))}
        </ul>
        <Link className="notice" href="/">Back to home</Link>
      </section>
    </main>
  );
}

export default function OrderPage() {
  return (
    <Suspense fallback={<main className="page"><p className="notice">Loading…</p></main>}>
      <OrderPageInner />
    </Suspense>
  );
}
