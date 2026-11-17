"use client";

import { useState } from "react";
import Link from "next/link";
import { createPublicClient, http, toHex, type Hex } from "viem";
import { generateBuyerKey, signMandate, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, ROOT } from "@/lib/pq/keystore";
import { buildMandate, encodeMandate, type Mandate } from "@/lib/mandate/encode";
import { approveCeiling } from "@/lib/mandate/approve";
import type { MandateDraft } from "@/lib/mandate/schema";
import { verifyMessage } from "@/lib/pq/verify";
import { MessageBadge } from "@/components/MessageBadge";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { txOutcome, fmtFusd, type TxState } from "@/lib/chain/txstatus";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const AGENT = process.env.NEXT_PUBLIC_AGENT_EVM as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

type Signed = { mandateMsg: Hex; mandateSig: Hex; buyerPk: Hex; sigBytes: number };

export default function MandatePage() {
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [buyer, setBuyer] = useState("");
  const [draft, setDraft] = useState<MandateDraft | null>(null);
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [signed, setSigned] = useState<Signed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approve, setApprove] = useState<{ hash: Hex; state: TxState; reason?: string } | null>(null);
  const [offerText, setOfferText] = useState("");
  const [offerVerified, setOfferVerified] = useState<boolean | null>(null);
  const [offer, setOffer] = useState<{ cartMsg: Hex; cartSig: Hex } | null>(null);
  const [relayMsg, setRelayMsg] = useState<string | null>(null);

  async function onMakeKey() {
    setKeyError(null);
    try {
      const existing = await loadKey(ROOT);
      const k = existing ?? generateBuyerKey();
      if (!existing) await saveKey(k, ROOT);
      setKey(k);
    } catch {
      setKeyError("Penyimpanan kunci di browser ini tidak tersedia (mode privat atau data diblokir).");
    }
  }

  async function onTranslate() {
    setError(null);
    setDraft(null);
    setSigned(null);
    const res = await fetch("/api/agent/parse", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: prompt }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(res.status === 503 ? "Agen belum tersedia (LLM belum dikonfigurasi). Tidak ada mandat dibuat." : `Gagal: ${body.error ?? res.status}`);
      return;
    }
    setDraft(body.draft as MandateDraft);
  }

  function onSign() {
    setError(null);
    if (!draft || !key) return setError("Buat kunci dan terjemahkan perintah dulu.");
    if (!ESCROW || !AGENT) return setError("Alamat escrow atau agen belum dikonfigurasi.");
    if (!ADDR.test(buyer)) return setError("Isi alamat wallet pembeli (0x + 40 hex).");
    const m = buildMandate(draft, { escrow: ESCROW, buyer: buyer as Hex, agent: AGENT, buyerPk: key.publicKey });
    const bytes = encodeMandate(m);
    const sig = signMandate(key.secretKey, hexToBytes(bytes));
    setMandate(m);
    setSigned({ mandateMsg: bytes, mandateSig: toHex(sig), buyerPk: toHex(key.publicKey), sigBytes: sig.length });
  }

  async function onApprove() {
    setError(null);
    if (!mandate || !FUSD) return setError("Tanda tangani mandat dan isi alamat token dulu.");
    try {
      const hash = await approveCeiling({ token: FUSD, spender: mandate.escrow, amount: mandate.maxTotal, buyer: mandate.buyer });
      setApprove({ hash, state: "pending" });
      const o = await txOutcome(client, hash);
      setApprove({ hash, state: o.state, reason: o.reason });
    } catch (e) {
      const msg = e instanceof Error && e.message === "NO_WALLET" ? "Pasang wallet EVM (mis. MetaMask) untuk menyetujui plafon." : "Approve gagal atau ditolak di wallet.";
      setError(msg);
    }
  }

  // Penawaran dicek di browser. Tidak terverifikasi = tombol terima nonaktif. Keranjang palsu tetap ditolak kontrak.
  function onOfferChange(text: string) {
    setOfferText(text);
    setRelayMsg(null);
    try {
      const o = JSON.parse(text) as { cartMsg: Hex; cartSig: Hex; merchantPk: Hex };
      const ok = verifyMessage(o.merchantPk, o.cartSig, o.cartMsg);
      setOfferVerified(ok);
      setOffer(ok ? { cartMsg: o.cartMsg, cartSig: o.cartSig } : null);
    } catch {
      setOfferVerified(null);
      setOffer(null);
    }
  }

  // Jumlah dan penerima tidak diambil dari klien. Kirim hanya pesan bertanda tangan.
  async function onAccept() {
    if (!signed || !offer) return;
    setRelayMsg("Mengirim ke relay…");
    const res = await fetch("/api/relay/open-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mandateMsg: signed.mandateMsg, mandateSig: signed.mandateSig, buyerPk: signed.buyerPk, cartMsg: offer.cartMsg, cartSig: offer.cartSig }),
    });
    const body = await res.json().catch(() => ({}));
    setRelayMsg(`${body.status ?? body.error ?? res.status}${body.reason ? " · " + body.reason : ""}`);
  }

  const approveChip = approve?.state === "ok" ? "chip-ok" : approve?.state === "failed" ? "chip-fail" : "chip-pending";

  return (
    <main className="page">
      <p className="eyebrow">Mandat belanja</p>
      <h1 className="title">Tetapkan batas, lalu setujui</h1>
      <p className="lede">Kunci dibuat di browser ini. Tidak ada yang dikirim ke server kecuali pesan yang sudah ditandatangani.</p>

      <section className="card" aria-labelledby="s1">
        <h2 id="s1">1. Kunci pembeli (ML-DSA-87)</h2>
        <div className="actions">
          <button className="btn" onClick={onMakeKey}>Buat kunci</button>
        </div>
        {key && <p data-testid="key-status" className="notice">Kunci tersimpan di browser ini.</p>}
        {keyError && <p className="notice notice-error">{keyError}</p>}
        <p className="notice notice-warn">
          Peringatan MVP: kunci privat disimpan di IndexedDB browser ini. Kalau data situs dihapus, kunci hilang. Kunci tidak pernah dikirim ke server.
        </p>
      </section>

      <section className="card" aria-labelledby="s2">
        <h2 id="s2">2. Perintah belanja</h2>
        <label className="label" htmlFor="prompt">Perintah belanja</label>
        <textarea id="prompt" aria-label="Perintah belanja" className="textarea" rows={3}
          value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="actions">
          <button className="btn" onClick={onTranslate}>Terjemahkan</button>
        </div>
      </section>

      {draft && (
        <section className="card" aria-labelledby="s3">
          <h2 id="s3">3. Periksa semua field sebelum tanda tangan</h2>
          <label className="label" htmlFor="buyer">Alamat wallet pembeli</label>
          <input id="buyer" aria-label="Alamat wallet pembeli" className="input mono"
            value={buyer} onChange={(e) => setBuyer(e.target.value.trim())} placeholder="0x..." />
          <dl data-testid="draft" className="fields">
            <dt>Chain</dt><dd>{draft.chainId}</dd>
            <dt>Plafon total</dt><dd className="mono">{fmtFusd(BigInt(draft.maxTotal))} <span className="notice">({draft.maxTotal} satuan dasar)</span></dd>
            <dt>Harga satuan maks</dt><dd className="mono">{fmtFusd(BigInt(draft.maxUnitPrice))}</dd>
            <dt>Jumlah</dt><dd>{draft.quantity}</dd>
            <dt>Merchant yang diizinkan</dt><dd className="hash">{draft.merchantAllowlist.join(", ") || "semua (kosong)"}</dd>
            <dt>Atribut wajib</dt><dd>{Object.entries(draft.requiredAttributes).map(([k, v]) => `${k}=${v}`).join(", ") || "-"}</dd>
            <dt>Kirim paling lambat (unix)</dt><dd className="mono">{draft.deliverBy}</dd>
            <dt>Kedaluwarsa (unix)</dt><dd className="mono">{draft.expiry}</dd>
            <dt>Nonce</dt><dd className="hash">{draft.nonce}</dd>
          </dl>
          <div className="actions">
            <button className="btn" onClick={onSign}>Tanda tangani mandat</button>
          </div>
          {signed && (
            <div data-testid="signature-status" className="card" style={{ padding: 12 }}>
              <p className="notice">Ditandatangani (ML-DSA-87, {signed.sigBytes} byte).</p>
              <p className="hash">mandateMsg: {signed.mandateMsg.slice(0, 66)}…</p>
              <h3 className="label" style={{ margin: "8px 0 0" }}>Sebelum setujui: buka jendela EVM pembeli</h3>
              <p className="notice">
                Testnet QoreChain menolak tx EVM dari akun yang tidak punya jendela otorisasi terbuka
                (&quot;no open EVM authorisation window&quot;). Jendela dibuka lewat tx Cosmos yang ditandatangani kunci pembeli,
                misalnya dengan skrip <span className="mono">scripts/chain/attacks/window.mjs</span>. Buka jendela dulu, baru setujui.
              </p>
              <div className="actions">
                <button className="btn btn-primary" onClick={onApprove}>Setujui plafon</button>
              </div>
              {approve && (
                <div data-testid="approve-status">
                  <span className={`chip ${approveChip}`}>
                    {approve.state === "ok" ? "approve berhasil" : approve.state === "failed" ? "approve gagal" : "approve menunggu"}
                  </span>
                  <p className="hash" style={{ margin: "4px 0 0" }}>{approve.hash}</p>
                  {approve.reason && <p className="notice">{approve.reason}</p>}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="s4">
        <h2 id="s4">4. Penawaran dari merchant</h2>
        <label className="label" htmlFor="offer">JSON penawaran merchant</label>
        <textarea id="offer" aria-label="JSON penawaran merchant" className="textarea mono" rows={4}
          value={offerText} onChange={(e) => onOfferChange(e.target.value)} placeholder='{"cartMsg":"0x…","cartSig":"0x…","merchantPk":"0x…"}' />
        <MessageBadge verified={offerVerified} />
        <div className="actions">
          <button className="btn btn-primary" disabled={!offer || !signed} onClick={onAccept}>Terima penawaran</button>
        </div>
        {relayMsg && <p role="status" className="notice hash">{relayMsg}</p>}
        <Link className="notice" href="/">Kembali ke beranda</Link>
      </section>

      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </main>
  );
}

function hexToBytes(h: Hex): Uint8Array {
  const s = h.slice(2);
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}
