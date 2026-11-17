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
  ["A1 cart melebihi maxTotal", "Escrow openOrder", "ExceedsMaxTotal"],
  ["A2 merchant tidak terdaftar", "Escrow openOrder (cek tanda tangan keranjang)", "InvalidCartSignature"],
  ["A3 atribut tidak sesuai mandat", "Escrow openOrder", "AttributeMismatch"],
  ["A4 keranjang lama dipakai ulang", "Escrow openOrder", "IntentMismatch / CartNonceUsed"],
  ["A5 kunci agent di luar allowlist", "x/abstractaccount (allowed_evm_calls)", "authenticator not permitted"],
  ["A6 order melewati bond", "Escrow openOrder lewat registry", "BondBelowRequired"],
  ["A7 merchant tidak kirim", "Escrow release lalu refundUnshipped", "NotShipped / refund setelah shipBy"],
  ["A8 sengketa palsu", "Court openDispute", "ditolak, deposit ke merchant"],
  ["A9 keranjang ditandatangani kunci lain", "Escrow openOrder", "InvalidCartSignature"],
];

type Loaded = { order: OrderView; disputed: boolean; verdict: { outcome: number; fine: bigint } | null };

function OrderPageInner() {
  const search = useSearchParams();
  const [input, setInput] = useState(search.get("id") ?? "");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tx, setTx] = useState<{ hash: Hex; state: TxState; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(id: string) {
    setError(null);
    setLoaded(null);
    if (!ESCROW || !COURT) return setError("Alamat escrow atau court belum dikonfigurasi.");
    if (!/^\d+$/.test(id)) return setError("ID order harus angka.");
    const orderId = BigInt(id);
    try {
      const order = (await client.readContract({ address: ESCROW, abi: escrowAbi, functionName: "orderOf", args: [orderId] })) as unknown as OrderView;
      if (order.state === 0) return setError("Order belum ada.");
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
      setLoaded({ order, disputed, verdict });
    } catch (e) {
      setError(`Gagal membaca order: ${e instanceof Error ? e.message.slice(0, 120) : "tidak diketahui"}`);
    }
  }

  useEffect(() => {
    if (search.get("id")) void load(search.get("id") as string);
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
      setError("Release gagal atau ditolak di wallet.");
    } finally {
      setBusy(false);
    }
  }

  const o = loaded?.order;
  const stateIdx = o?.state ?? 0;

  return (
    <main className="page">
      <p className="eyebrow">Order dan sengketa</p>
      <h1 className="title">Status order</h1>
      <p className="lede">Status dibaca langsung dari escrow dan court di chain. Halaman ini tidak menyimpan apa pun.</p>

      <section className="card" aria-labelledby="look">
        <h2 id="look">Cari order</h2>
        <label className="label" htmlFor="oid">ID order</label>
        <input id="oid" aria-label="ID order" className="input mono" inputMode="numeric" value={input}
          onChange={(e) => setInput(e.target.value.trim())} placeholder="contoh: 1" />
        <div className="actions">
          <button className="btn btn-primary" onClick={() => load(input)}>Lihat order</button>
        </div>
        {error && <p role="alert" className="notice notice-error">{error}</p>}
      </section>

      {o && loaded && (
        <section className="card" aria-labelledby="st" data-testid="order-card">
          <h2 id="st">Order {input}</h2>
          <p><span className={`chip ${stateIdx === 3 ? "chip-ok" : stateIdx === 4 ? "chip-fail" : "chip-pending"}`} data-testid="order-state">{STATE_LABEL[stateIdx] ?? "tidak dikenal"}</span></p>
          <dl className="fields">
            <dt>Pembeli</dt><dd><HashValue value={o.buyer} /></dd>
            <dt>Merchant</dt><dd><HashValue value={o.merchant} /></dd>
            <dt>Total</dt><dd className="mono">{fmtFusd(o.total)}</dd>
            <dt>Kirim paling lambat</dt><dd><LocalTime unix={Number(o.shipBy)} /></dd>
            <dt>Klaim kirim</dt><dd>{o.shippedAt > 0n ? <LocalTime unix={Number(o.shippedAt)} /> : "belum ada"}</dd>
          </dl>

          <h3 className="label" style={{ margin: "8px 0 0" }}>Sengketa dan putusan</h3>
          {loaded.verdict ? (
            <p className="notice" data-testid="verdict">Putusan court: {OUTCOME_LABEL[loaded.verdict.outcome] ?? "tidak dikenal"}. Denda: {fmtFusd(loaded.verdict.fine)}.</p>
          ) : loaded.disputed ? (
            <p className="notice">Sengketa tercatat. Putusan belum terbaca dari chain.</p>
          ) : (
            <p className="notice">Belum ada sengketa untuk order ini.</p>
          )}

          <div className="actions">
            {stateIdx === 2 && (
              <button className="btn btn-primary" disabled={busy} onClick={onRelease}>Terima dana (release)</button>
            )}
            <button className="btn" disabled title="Sengketa butuh pesan bertanda tangan. Belum dihubungkan di UI.">
              Ajukan sengketa (belum di UI)
            </button>
          </div>
          {tx && (
            <div data-testid="release-status">
              <span className={`chip ${tx.state === "ok" ? "chip-ok" : tx.state === "failed" ? "chip-fail" : "chip-pending"}`}>
                {tx.state === "ok" ? "release berhasil" : tx.state === "failed" ? "release gagal" : "release menunggu"}
              </span>
              <p style={{ margin: "4px 0 0" }}><HashValue value={tx.hash} /></p>
              {tx.reason && <p className="notice">{tx.reason}</p>}
            </div>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="layers">
        <h2 id="layers">Lapisan yang menolak tiap skenario</h2>
        <p className="notice">Setiap serangan A1–A9 ditolak di lapisan yang sama dengan bukti tx di docs/evidence/attacks.md.</p>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12 }}>
          {LAYERS.map(([s, l, e]) => (
            <li key={s}>
              <div><strong>{s}</strong><br /><span className="notice">Ditolak oleh: {l}</span><br /><span className="notice mono">{e}</span></div>
            </li>
          ))}
        </ul>
        <Link className="notice" href="/">Kembali ke beranda</Link>
      </section>
    </main>
  );
}

export default function OrderPage() {
  return (
    <Suspense fallback={<main className="page"><p className="notice">Memuat…</p></main>}>
      <OrderPageInner />
    </Suspense>
  );
}
