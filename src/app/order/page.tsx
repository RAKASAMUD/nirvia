"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { createPublicClient, http, type Hex } from "viem";
import { readVerdict } from "@/lib/chain/dispute";
import { returnAbi } from "@/lib/chain/returns";
import { DisputePanel } from "./DisputePanel";
import { ReturnPanel } from "./ReturnPanel";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { txOutcome, fmtFusd, fmtFusdNumber, type TxState } from "@/lib/chain/txstatus";
import { courtAbi, escrowAbi, OUTCOME_LABEL, STATE_LABEL, type OrderView } from "@/lib/chain/order-abi";
import { RULES } from "@/lib/agent/facts";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { AppHeader } from "@/components/ui/AppHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TechnicalDetails } from "@/components/ui/TechnicalDetails";
import s from "./order.module.css";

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
  ["A7 merchant does not ship", "Escrow release, then refundUnshipped", "NotShipped / refund after shipBy"],
  ["A8 false dispute", "Court openDispute", "rejected, deposit goes to merchant"],
  ["A9 cart signed by another key", "Escrow openOrder", "InvalidCartSignature"],
];

type Loaded = { order: OrderView; disputed: boolean; verdict: { outcome: number; fine: bigint } | null; returnWindow: bigint };

// Membaca order dari chain tanpa mengubah state. Hasilnya diterapkan oleh pemanggil.
async function readOrder(id: string): Promise<{ error?: string; loaded?: Loaded }> {
  if (!ESCROW || !COURT) return { error: "Escrow or court address is not configured." };
  if (!/^\d+$/.test(id)) return { error: "Order ID must be a number." };
  const orderId = BigInt(id);
  try {
    const order = (await client.readContract({ address: ESCROW, abi: escrowAbi, functionName: "orderOf", args: [orderId] })) as unknown as OrderView;
    if (order.state === 0) return { error: "Order does not exist yet." };
    const disputed = (await client.readContract({ address: COURT, abi: courtAbi, functionName: "disputed", args: [orderId] })) as boolean;
    // RPC membatasi getLogs 10000 blok, jadi putusan dicari per potongan (lihat readVerdict). Hanya kalau ada sengketa.
    let verdict: Loaded["verdict"] = null;
    if (disputed) {
      try {
        verdict = await readVerdict(client, COURT, orderId, { fromTs: order.paidAt });
      } catch {
        verdict = null;
      }
    }
    const returnWindow = await client.readContract({ address: ESCROW, abi: returnAbi, functionName: "returnWindow" });
    return { loaded: { order, disputed, verdict, returnWindow } };
  } catch (e) {
    return { error: `Failed to read order: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}` };
  }
}

// Jam yang berjalan tiap detik untuk hitung mundur. Dibaca di klien saja (halaman ini belum punya order saat SSR).
function useNow(): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function fmtLeft(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${m}:${String(sec % 60).padStart(2, "0")}`;
}

// Satu kalimat status dan satu baris pendukung, dipilih dari keadaan order saat ini.
function headline(o: OrderView, disputed: boolean, now: bigint): { line: ReactNode; sub: ReactNode } {
  if (o.state === 3) return { line: "Paid to the merchant.", sub: "The funds were released after the dispute window closed." };
  if (o.state === 4 && disputed) return { line: "Refunded to the buyer.", sub: "The court ruled for the buyer. The funds went back to you." };
  if (o.state === 4) return { line: "Returned to the buyer.", sub: "The order was refunded. The funds went back to you." };
  if (disputed) return { line: "A dispute was opened.", sub: "The court decides in the same transaction, from the signed messages." };
  if (o.shippedAt === 0n) {
    if (now <= o.shipBy) {
      return {
        line: <>The merchant has until <LocalTime unix={Number(o.shipBy)} /> to ship.</>,
        sub: "Your money stays in escrow until the item is shipped.",
      };
    }
    return {
      line: "The ship-by time passed with no ship claim.",
      sub: "You can ask for a refund. Opening a dispute needs a 5 fUSD deposit, which comes back to you if you win.",
    };
  }
  if (o.shippedAt > o.shipBy) return { line: "Shipped late.", sub: "You can open a dispute. The contract refunds you and fines the merchant." };
  const left = Number(o.shippedAt + BigInt(RULES.disputeWindowSec) - now);
  if (left > 0) return { line: "Shipped on time.", sub: `Funds release to the merchant in ${fmtLeft(left)}.` };
  return { line: "Shipped on time.", sub: "The dispute window has closed. The funds can be released to the merchant." };
}

function OrderPageInner() {
  const search = useSearchParams();
  const now = useNow();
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
  const late = shipped && o !== undefined && o.shippedAt > o.shipBy;
  const pastShipBy = o !== undefined && now > o.shipBy;
  const releaseOpen = o !== undefined && shipped && now >= o.shippedAt + BigInt(RULES.disputeWindowSec);

  // Tahap nyata dari chain. Hanya tahap yang sudah terjadi plus satu tahap berikutnya yang ditampilkan.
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
  const nextOpen = stages.findIndex((st) => !st.done);
  const visibleStages = stages.filter((st, i) => st.done || i === nextOpen);

  // Satu kartu aksi per keadaan. Sengketa hanya ditawarkan saat sudah masuk akal (ship-by lewat atau klaim terlambat).
  let action: ReactNode = null;
  if (o && loaded) {
    const releaseButton =
      stateIdx === 2 && o.returnStatus !== 1 ? (
        <div className={s.actions}>
          <Button onClick={onRelease} disabled={busy || !releaseOpen} title="Pays the escrowed total to the merchant. Allowed after the dispute window closes.">
            Release to merchant
          </Button>
          {!releaseOpen && <p className={s.notice}>Available after the dispute window ends.</p>}
        </div>
      ) : null;

    if (loaded.verdict) {
      action = (
        <>
          <h3 className={s.h3}>Decided by the contract</h3>
          <p className={s.notice} data-testid="verdict">Court verdict: {OUTCOME_LABEL[loaded.verdict.outcome] ?? "unknown"}. Fine: {fmtFusd(loaded.verdict.fine)}.</p>
        </>
      );
    } else if (loaded.disputed) {
      action = (
        <>
          <h3 className={s.h3}>Dispute recorded</h3>
          <p className={s.notice}>The verdict has not been read from chain yet.</p>
        </>
      );
    } else if (stateIdx === 3) {
      action = (
        <>
          <h3 className={s.h3}>Paid to the merchant</h3>
          <p className={s.notice}>The funds were released after the dispute window closed. Nothing else to do here.</p>
        </>
      );
    } else if (stateIdx === 4) {
      action = <ReturnPanel orderId={BigInt(input)} order={o} returnWindow={loaded.returnWindow} onDone={() => load(input)} />;
    } else if (!shipped && !pastShipBy) {
      action = (
        <>
          <h3 className={s.h3}>Nothing to do yet</h3>
          <p className={s.notice}>You can ask for a refund after <LocalTime unix={Number(o.shipBy)} /> if there is still no ship claim.</p>
        </>
      );
    } else if (!shipped) {
      action = <DisputePanel orderId={BigInt(input)} order={o} disputed={loaded.disputed} onDone={() => load(input)} />;
    } else if (!late) {
      action = (
        <>
          <h3 className={s.h3}>Shipped on time</h3>
          <p className={s.notice}>
            A dispute would be rejected here. A dispute only covers items that were not shipped or shipped late, and the 5 fUSD deposit would go to the merchant.
          </p>
          <ReturnPanel orderId={BigInt(input)} order={o} returnWindow={loaded.returnWindow} onDone={() => load(input)} />
          {releaseButton}
        </>
      );
    } else {
      action = (
        <>
          <DisputePanel orderId={BigInt(input)} order={o} disputed={loaded.disputed} onDone={() => load(input)} />
          <ReturnPanel orderId={BigInt(input)} order={o} returnWindow={loaded.returnWindow} onDone={() => load(input)} />
          {releaseButton}
        </>
      );
    }
  }

  const h = o ? headline(o, loaded?.disputed ?? false, now) : null;

  const findForm = (
    <div className={s.find}>
      <label className={s.label} htmlFor="oid">Order ID</label>
      <div className={s.findRow}>
        <input id="oid" aria-label="Order ID" className={`${s.field} ${s.mono}`} inputMode="numeric" value={input}
          onChange={(e) => setInput(e.target.value.trim())} placeholder="e.g. 1" />
        <Button onClick={() => load(input)} variant={o ? "secondary" : "primary"} arrow={!o}>View order</Button>
      </div>
    </div>
  );

  return (
    <>
      <AppHeader />

      <div className="app-canvas">
      <main className={s.page}>
        <header className={s.intro}>
          {o ? (
            <>
              <p className={s.eyebrow}>Order #{input}</p>
              <div className={s.amountRow}>
                <p className={s.amount}>
                  <span>{fmtFusdNumber(o.total)}</span>
                  <span className={s.unit}>fUSD</span>
                </p>
                <Chip tone={stateIdx === 3 ? "ok" : stateIdx === 4 ? "warn" : "neutral"}>{STATE_LABEL[stateIdx] ?? "unknown"}</Chip>
              </div>
              {h && (
                <>
                  <p className={s.line} data-testid="order-state">{h.line}</p>
                  <p className={s.sub}>{h.sub}</p>
                </>
              )}
            </>
          ) : (
            <>
              <p className={s.eyebrow}>Orders and disputes</p>
              <h1 className={s.h1}>Find your order.</h1>
              <p className={s.lede}>Status is read straight from the escrow and court contracts on chain. This page stores nothing.</p>
            </>
          )}
        </header>

        {error && <p role="alert" className={s.noticeError}>{error}</p>}

        {!o && (
          <div className={s.entry}>
            <section className={s.card} aria-labelledby="look">
              <h2 id="look" className={s.h2}>Order ID</h2>
              <p className={s.notice}>Enter the order number. Merchants can also open an order from the dashboard.</p>
              {findForm}
            </section>
            <aside className={`${s.card} ${s.rulesCard}`} aria-labelledby="fixed-rules">
              <h2 id="fixed-rules" className={s.kicker}>Fixed rules</h2>
              <dl className={s.ruleList}>
                <div className={s.ruleRow}>
                  <dt>Dispute deposit<span>Back to you if the dispute is valid</span></dt>
                  <dd className={s.money}>{RULES.disputeDepositFusd} fUSD</dd>
                </div>
                <div className={s.ruleRow}>
                  <dt>Fine if the merchant loses<span>Paid to you from the merchant&apos;s bond</span></dt>
                  <dd className={s.money}>{RULES.merchantFineFusd} fUSD</dd>
                </div>
                <div className={s.ruleRow}>
                  <dt>Dispute window<span>After a ship claim, before funds release</span></dt>
                  <dd className={s.money}>{RULES.disputeWindowSec} s</dd>
                </div>
                <div className={s.ruleRow}>
                  <dt>Return window<span>After a return request</span></dt>
                  <dd className={s.money}>{RULES.returnWindowSec} s</dd>
                </div>
              </dl>
            </aside>
          </div>
        )}

        {o && loaded && (
          <section className={s.card} data-testid="order-card">
            <div className={s.grid}>
              <div className={s.action}>{action}</div>

              <aside className={s.progress} aria-label="Progress">
                <h2 className={s.kicker}>Progress</h2>
                <ol className={s.timeline}>
                  {visibleStages.map((st) => (
                    <li key={st.title} className={`${s.stage} ${st.done ? s.stageDone : ""}`}>
                      <span className={s.stageDot} aria-hidden="true">{st.done ? st.icon : "·"}</span>
                      <span className={s.stageTitle}>{st.title}</span>
                      <span className={s.stageDetail}>{st.detail}</span>
                    </li>
                  ))}
                </ol>
              </aside>
            </div>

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

        {o && (
          <details className={s.other}>
            <summary>Look up another order</summary>
            {findForm}
          </details>
        )}

        <details className={s.rules}>
          <summary>See the rules</summary>
          <p className={s.notice}>Disputes are decided by contract code. No AI in the verdict. Same inputs always give the same result.</p>
          <div className={s.outcome}>
            <span>If shipped on time</span>
            <strong>Dispute rejected: buyer deposit goes to the merchant</strong>
          </div>
          <div className={s.outcome}>
            <span>If not shipped, or shipped late</span>
            <strong>Refund to you, merchant fined, deposit returned</strong>
          </div>
          <h2 className={s.kicker}>Layer that rejects each scenario</h2>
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
        </details>

        <ButtonLink href="/" variant="ghost" className={s.back}>Back to home</ButtonLink>
      </main>
      </div>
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
