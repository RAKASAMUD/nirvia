"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createPublicClient, http, parseAbiItem, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { txOutcome, fmtFusd, fmtFusdNumber, type TxState } from "@/lib/chain/txstatus";
import { courtAbi, escrowAbi, OUTCOME_LABEL, STATE_LABEL, type OrderView } from "@/lib/chain/order-abi";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { FloatingHeader } from "@/components/ui/FloatingHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TechnicalDetails } from "@/components/ui/TechnicalDetails";
import s from "./order.module.css";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const COURT = process.env.NEXT_PUBLIC_COURT as Hex | undefined;
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

const TABS = [
  { key: "buyer", label: "Buyer", href: "/mandate" },
  { key: "merchant", label: "Merchant", href: "/dashboard" },
  { key: "orders", label: "Orders", href: "/order" },
];

// Lapisan yang menolak tiap skenario serangan. Bukti tx ada di docs/evidence/attacks.md.
const LAYERS: [string, string, string][] = [
  ["A1 cart exceeds maxTotal", "Escrow openOrder", "ExceedsMaxTotal"],
  ["A2 merchant not registered", "Escrow openOrder (cart signature check)", "InvalidCartSignature"],
  ["A3 attributes do not match the mandate", "Escrow openOrder", "AttributeMismatch"],
  ["A4 old cart reused", "Escrow openOrder", "IntentMismatch / CartNonceUsed"],
  ["A5 agent key outside the allowlist", "x/abstractaccount (allowed_evm_calls)", "authenticator not permitted"],
  ["A6 order exceeds bond", "Escrow openOrder via registry", "BondBelowRequired"],
  ["A7 merchant does not ship", "Escrow release, then refundUnshipped", "NotShipped / refund after shipBy"],
  ["A8 false dispute", "Court openDispute", "rejected, deposit goes to merchant"],
  ["A9 cart signed by another key", "Escrow openOrder", "InvalidCartSignature"],
];

type Loaded = { order: OrderView; disputed: boolean; verdict: { outcome: number; fine: bigint } | null };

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

function OrderPageInner() {
  const search = useSearchParams();
  const [input, setInput] = useState(search.get("id") ?? "");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tx, setTx] = useState<{ hash: Hex; state: TxState; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);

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
  const shipped = o ? o.shippedAt > 0n : false;

  // Tahap nyata dari chain. Tidak ada tahap yang diisi tebakan.
  const stages: { title: string; detail: string; done: boolean; icon: string }[] = o
    ? [
        { title: "Mandate signed", detail: "Buyer · ML-DSA-87", done: true, icon: "✓" },
        { title: "Order opened", detail: stateIdx >= 1 ? "Funds locked · cart verified" : "Not opened", done: stateIdx >= 1, icon: "✓" },
        { title: "Ship claim", detail: shipped ? `Recorded ${new Date(Number(o.shippedAt) * 1000).toISOString().slice(0, 10)}` : "Not recorded", done: shipped, icon: "✓" },
        { title: "Dispute opened", detail: loaded?.disputed ? "Dispute recorded on chain" : "No dispute", done: !!loaded?.disputed, icon: "⚖" },
        {
          title: "Verdict",
          detail: loaded?.verdict ? (OUTCOME_LABEL[loaded.verdict.outcome] ?? "unknown") : "Settled by contract",
          done: !!loaded?.verdict,
          icon: "⚖",
        },
      ]
    : [];

  return (
    <>
      <FloatingHeader active="orders" tabs={TABS} />

      <main className={s.page}>
        <header className={s.intro}>
          {o ? (
            <>
              <p className={s.eyebrow}>Order #{input}</p>
              <p className={s.amount}>
                <span>{fmtFusdNumber(o.total)}</span>
                <span className={s.unit}>fUSD</span>
              </p>
              <p className={s.accent} data-testid="order-state">
                {stateIdx === 1 || stateIdx === 2 ? "held in escrow." : stateIdx === 3 ? "paid to the merchant." : stateIdx === 4 ? "returned to the buyer." : (STATE_LABEL[stateIdx] ?? "unknown")}
              </p>
            </>
          ) : (
            <>
              <p className={s.eyebrow}>Orders and disputes</p>
              <h1 className={s.h1}>Order status</h1>
              <p className={s.lede}>Status is read directly from the escrow and court on chain. This page stores nothing.</p>
            </>
          )}
        </header>

        <section className={s.card} aria-labelledby="look">
          <h2 id="look" className={s.h2}>Find order</h2>
          <label className={s.label} htmlFor="oid">Order ID</label>
          <input id="oid" aria-label="Order ID" className={`${s.field} ${s.mono}`} inputMode="numeric" value={input}
            onChange={(e) => setInput(e.target.value.trim())} placeholder="e.g. 1" />
          <div className={s.actions}>
            {/* Satu CTA oranye per layar: setelah order tampil, tombol ini turun jadi sekunder. */}
            <Button onClick={() => load(input)} variant={o ? "secondary" : "primary"} arrow={!o}>View order</Button>
          </div>
          {error && <p role="alert" className={s.noticeError}>{error}</p>}
        </section>

        {o && loaded && (
          <section className={s.card} aria-labelledby="st" data-testid="order-card">
            <h2 id="st" className={s.h2}>Timeline</h2>
            <ol className={s.timeline}>
              {stages.map((st) => (
                <li key={st.title} className={`${s.stage} ${st.done ? s.stageDone : ""}`}>
                  <span className={s.stageDot} aria-hidden="true">{st.icon}</span>
                  <span className={s.stageTitle}>{st.title}</span>
                  <span className={s.stageDetail}>{st.detail}</span>
                </li>
              ))}
            </ol>
            <div className={s.stateRow}>
              <Chip tone={stateIdx === 3 ? "ok" : stateIdx === 4 ? "warn" : "neutral"}>{STATE_LABEL[stateIdx] ?? "unknown"}</Chip>
            </div>

            <div className={s.columns}>
              <div className={s.dispute}>
                <h3 className={s.h3}>Open a dispute</h3>
                <div className={s.clause}>
                  <strong>Not shipped or shipped late</strong>
                  <span>The only clause the court contract accepts. Your deposit comes back if the claim holds.</span>
                </div>
                <p className={s.notice}>Opening a dispute from this page is not wired yet. It needs a signed message.</p>
                <div className={s.actions}>
                  <Button disabled title="Not wired into the UI yet. Needs a signed dispute message.">Start dispute (not in UI yet)</Button>
                </div>
              </div>

              <div className={s.verdictCard}>
                <div className={s.verdictHead}>
                  <h3 className={s.verdictTitle}>Decided by rules.</h3>
                  <Chip tone="neutral">No AI in this path</Chip>
                </div>
                <p className={s.verdictBody}>The contract checks the signed mandate, the cart, and the ship claim. Same inputs, same result.</p>
                <div className={s.outcome}>
                  <span>If shipped on time</span>
                  <strong>Dispute rejected: buyer deposit goes to the merchant</strong>
                </div>
                <div className={s.outcome}>
                  <span>If not shipped, or shipped late</span>
                  <strong>Refund to you, merchant fined, deposit returned</strong>
                </div>
                <div className={s.actions}>
                  {/* Sengketa diputus dalam tx yang sama (Court.openDispute), jadi tidak ada status "sengketa menunggu".
                      Release hanya untuk state Shipped; kontrak menolak (DisputeWindowOpen) sebelum jendela sengketa lewat. */}
                  {stateIdx === 2 && (
                    <Button onClick={onRelease} disabled={busy} title="Pays the escrowed total to the merchant. Allowed after the dispute window closes.">
                      Release to merchant
                    </Button>
                  )}
                  <Button variant="ghost" disabled title="Escrow startReturn needs a buyer-signed return message. Not wired into the UI yet.">
                    Request a return (not in UI yet)
                  </Button>
                </div>
              </div>
            </div>

            {loaded.verdict ? (
              <p className={s.notice} data-testid="verdict">Court verdict: {OUTCOME_LABEL[loaded.verdict.outcome] ?? "unknown"}. Fine: {fmtFusd(loaded.verdict.fine)}.</p>
            ) : loaded.disputed ? (
              <p className={s.notice}>Dispute recorded. The verdict has not been read from chain yet.</p>
            ) : (
              <p className={s.notice}>No dispute for this order.</p>
            )}

            {tx && (
              <div data-testid="release-status" className={s.txBox}>
                <Chip tone={tx.state === "ok" ? "ok" : tx.state === "failed" ? "warn" : "neutral"}>
                  {tx.state === "ok" ? "release succeeded" : tx.state === "failed" ? "release failed" : "release pending"}
                </Chip>
                <p className={s.txHash}><HashValue value={tx.hash} /></p>
                {tx.reason && <p className={s.notice}>{tx.reason}</p>}
              </div>
            )}

            <TechnicalDetails>
              <dl className={s.fields}>
                <dt>Buyer</dt><dd><HashValue value={o.buyer} /></dd>
                <dt>Merchant</dt><dd><HashValue value={o.merchant} /></dd>
                <dt>Total</dt><dd>{fmtFusd(o.total)}</dd>
                <dt>Ship by</dt><dd><LocalTime unix={Number(o.shipBy)} /></dd>
                <dt>Ship claim</dt><dd>{shipped ? <LocalTime unix={Number(o.shippedAt)} /> : "none yet"}</dd>
              </dl>
            </TechnicalDetails>
          </section>
        )}

        <section className={s.card} aria-labelledby="layers">
          <h2 id="layers" className={s.h2}>Layer that rejects each scenario</h2>
          <p className={s.notice}>Each attack A1–A9 is rejected by the layer listed below. Tx evidence is in docs/evidence/attacks.md.</p>
          <ul className={s.layers}>
            {LAYERS.map(([name, layer, err]) => (
              <li key={name} className={s.layer}>
                <strong>{name}</strong>
                <span>Rejected by: {layer}</span>
                <span className={s.mono}>{err}</span>
              </li>
            ))}
          </ul>
          <ButtonLink href="/" variant="ghost">Back to home</ButtonLink>
        </section>
      </main>
    </>
  );
}

export default function OrderPage() {
  return (
    <Suspense fallback={<main className="page"><p className="notice">Loading…</p></main>}>
      <OrderPageInner />
    </Suspense>
  );
}
