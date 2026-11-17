"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toHex, type Hex } from "viem";
import { generateBuyerKey, signMandate, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, ROOT } from "@/lib/pq/keystore";
import { buildMandate, encodeMandate, type Mandate } from "@/lib/mandate/encode";
import type { MandateDraft } from "@/lib/mandate/schema";
import { verifyMessage } from "@/lib/pq/verify";
import { MessageBadge } from "@/components/MessageBadge";
import { BurnerPanel } from "@/components/BurnerPanel";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { fmtFusd } from "@/lib/chain/txstatus";
import { decodeCartLink } from "@/lib/format";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const AGENT = process.env.NEXT_PUBLIC_AGENT_EVM as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

type Signed = { mandateMsg: Hex; mandateSig: Hex; buyerPk: Hex; sigBytes: number };
type Offer = { cartMsg: Hex; cartSig: Hex; merchantPk: Hex };

function MandatePageInner() {
  const search = useSearchParams();
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [buyer, setBuyer] = useState("");
  const [draft, setDraft] = useState<DraftView | null>(null);
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [signed, setSigned] = useState<Signed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offerText, setOfferText] = useState("");
  const [linkInput, setLinkInput] = useState("");
  const [offerVerified, setOfferVerified] = useState<boolean | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [relayMsg, setRelayMsg] = useState<string | null>(null);

  useEffect(() => {
    const c = search.get("cart");
    if (c) applyOffer(decodeCartLink(c) ? JSON.stringify(decodeCartLink(c)) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      setError(
        body.error === "LLM_BUSY" ? "Penyedia AI sedang penuh. Coba lagi beberapa menit lagi. Tidak ada mandat dibuat."
        : res.status === 503 ? "Agen belum tersedia (LLM belum dikonfigurasi). Tidak ada mandat dibuat."
        : `Gagal: ${body.error ?? res.status}`,
      );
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

  // Penawaran dicek di browser. Tidak terverifikasi = tombol terima nonaktif. Keranjang palsu tetap ditolak kontrak.
  function applyOffer(text: string) {
    setOfferText(text);
    setRelayMsg(null);
    try {
      const o = JSON.parse(text) as Offer;
      const ok = verifyMessage(o.merchantPk, o.cartSig, o.cartMsg);
      setOfferVerified(ok);
      setOffer(ok ? { cartMsg: o.cartMsg, cartSig: o.cartSig, merchantPk: o.merchantPk } : null);
    } catch {
      setOfferVerified(null);
      setOffer(null);
    }
  }

  // Terima tautan atau kode keranjang (dengan atau tanpa URL lengkap).
  function onLinkPaste(raw: string) {
    setLinkInput(raw);
    let code = raw.trim();
    try {
      const u = new URL(code);
      code = u.searchParams.get("cart") ?? code;
    } catch {
      // bukan URL: pakai teks apa adanya
    }
    const obj = code ? decodeCartLink(code) : null;
    if (obj) applyOffer(JSON.stringify(obj));
    else if (code) applyOffer(code);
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
          <BurnerPanel token={FUSD} spender={ESCROW} amount={mandate?.maxTotal ?? null} onBuyer={(a) => setBuyer(a)} />
          <dl data-testid="draft" className="fields">
            <dt>Plafon total</dt><dd className="mono">{fmtFusd(BigInt(draft.maxTotal))}</dd>
            <dt>Harga satuan maks</dt><dd className="mono">{fmtFusd(BigInt(draft.maxUnitPrice))}</dd>
            <dt>Jumlah</dt><dd>{draft.quantity}</dd>
            <dt>Merchant yang diizinkan</dt><dd className="hash">{draft.merchantAllowlist.map((a) => <HashValue key={a} value={a} />)}</dd>
            <dt>Atribut wajib</dt><dd>{Object.entries(draft.requiredAttributes).map(([k, v]) => `${k}=${v}`).join(", ") || "-"}</dd>
            <dt>Kirim paling lambat</dt><dd><LocalTime unix={draft.deliverBy} /></dd>
            <dt>Kedaluwarsa</dt><dd><LocalTime unix={draft.expiry} /></dd>
            <dt>Nonce</dt><dd><HashValue value={draft.nonce} /></dd>
          </dl>
          <div className="actions">
            <button className="btn" onClick={onSign}>Tanda tangani mandat</button>
          </div>
          {signed && (
            <div data-testid="signature-status" className="card" style={{ padding: 12 }}>
              <p className="notice">Ditandatangani (ML-DSA-87, {signed.sigBytes} byte).</p>
              <p><HashValue value={signed.mandateMsg} label="mandateMsg" /></p>

              <p className="notice">Setujui plafon fUSD ke escrow lewat wallet burner di atas. Jendela EVM harus terbuka dulu.</p>
            </div>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="s4">
        <h2 id="s4">4. Penawaran dari merchant</h2>
        <label className="label" htmlFor="link">Tautan atau kode keranjang</label>
        <input id="link" aria-label="Tautan atau kode keranjang" className="input mono" value={linkInput}
          onChange={(e) => onLinkPaste(e.target.value)} placeholder="Tempel tautan dari merchant" />
        <MessageBadge verified={offerVerified} />
        <details>
          <summary className="notice" style={{ cursor: "pointer" }}>Detail teknis: JSON penawaran</summary>
          <label className="label" htmlFor="offer" style={{ marginTop: 8, display: "block" }}>JSON penawaran merchant</label>
          <textarea id="offer" aria-label="JSON penawaran merchant" className="textarea mono" rows={4}
            value={offerText} onChange={(e) => applyOffer(e.target.value)} placeholder='{"cartMsg":"0x…","cartSig":"0x…","merchantPk":"0x…"}' />
        </details>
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

type DraftView = MandateDraft;

export default function MandatePage() {
  return (
    <Suspense fallback={<main className="page"><p className="notice">Memuat…</p></main>}>
      <MandatePageInner />
    </Suspense>
  );
}

function hexToBytes(h: Hex): Uint8Array {
  const s = h.slice(2);
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}
