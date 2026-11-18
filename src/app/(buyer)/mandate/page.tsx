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
      setKeyError("Key storage in this browser is unavailable (private mode or blocked site data).");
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
        body.error === "LLM_BUSY" ? "The AI provider is busy. Try again in a few minutes. No mandate was created."
        : res.status === 503 ? "The agent is not available (LLM not configured). No mandate was created."
        : `Failed: ${body.error ?? res.status}`,
      );
      return;
    }
    setDraft(body.draft as MandateDraft);
  }

  function onSign() {
    setError(null);
    if (!draft || !key) return setError("Create a key and translate the request first.");
    if (!ESCROW || !AGENT) return setError("Escrow or agent address is not configured.");
    if (!ADDR.test(buyer)) return setError("Enter the buyer wallet address (0x + 40 hex).");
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
    setRelayMsg("Sending to relay…");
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
      <p className="eyebrow">Shopping mandate</p>
      <h1 className="title">Set the limits, then approve</h1>
      <p className="lede">The key is created in this browser. Nothing is sent to the server except signed messages.</p>

      <section className="card" aria-labelledby="s1">
        <h2 id="s1">1. Buyer key (ML-DSA-87)</h2>
        <div className="actions">
          <button className="btn" onClick={onMakeKey}>Create key</button>
        </div>
        {key && <p data-testid="key-status" className="notice">Key saved in this browser.</p>}
        {keyError && <p className="notice notice-error">{keyError}</p>}
        <p className="notice notice-warn">
          MVP warning: the private key is stored in this browser&apos;s IndexedDB. If site data is cleared, the key is lost. The key is never sent to the server.
        </p>
      </section>

      <section className="card" aria-labelledby="s2">
        <h2 id="s2">2. Shopping request</h2>
        <label className="label" htmlFor="prompt">Shopping request</label>
        <textarea id="prompt" aria-label="Shopping request" className="textarea" rows={3}
          value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="actions">
          <button className="btn" onClick={onTranslate}>Translate</button>
        </div>
      </section>

      {draft && (
        <section className="card" aria-labelledby="s3">
          <h2 id="s3">3. Check every field before signing</h2>
          <label className="label" htmlFor="buyer">Buyer wallet address</label>
          <input id="buyer" aria-label="Buyer wallet address" className="input mono"
            value={buyer} onChange={(e) => setBuyer(e.target.value.trim())} placeholder="0x..." />
          <BurnerPanel token={FUSD} spender={ESCROW} amount={mandate?.maxTotal ?? null} onBuyer={(a) => setBuyer(a)} />
          <dl data-testid="draft" className="fields">
            <dt>Total cap</dt><dd className="mono">{fmtFusd(BigInt(draft.maxTotal))}</dd>
            <dt>Max unit price</dt><dd className="mono">{fmtFusd(BigInt(draft.maxUnitPrice))}</dd>
            <dt>Quantity</dt><dd>{draft.quantity}</dd>
            <dt>Allowed merchants</dt><dd className="hash">{draft.merchantAllowlist.map((a) => <HashValue key={a} value={a} />)}</dd>
            <dt>Required attributes</dt><dd>{Object.entries(draft.requiredAttributes).map(([k, v]) => `${k}=${v}`).join(", ") || "-"}</dd>
            <dt>Ship by</dt><dd><LocalTime unix={draft.deliverBy} /></dd>
            <dt>Expires</dt><dd><LocalTime unix={draft.expiry} /></dd>
            <dt>Nonce</dt><dd><HashValue value={draft.nonce} /></dd>
          </dl>
          <div className="actions">
            <button className="btn" onClick={onSign}>Sign mandate</button>
          </div>
          {signed && (
            <div data-testid="signature-status" className="card" style={{ padding: 12 }}>
              <p className="notice">Signed (ML-DSA-87, {signed.sigBytes} bytes).</p>
              <p><HashValue value={signed.mandateMsg} label="mandateMsg" /></p>

              <p className="notice">Approve the fUSD cap to escrow with the burner wallet above. The EVM window must be open first.</p>
            </div>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="s4">
        <h2 id="s4">4. Merchant offer</h2>
        <label className="label" htmlFor="link">Cart link or code</label>
        <input id="link" aria-label="Cart link or code" className="input mono" value={linkInput}
          onChange={(e) => onLinkPaste(e.target.value)} placeholder="Paste the link from the merchant" />
        <MessageBadge verified={offerVerified} />
        <details>
          <summary className="notice" style={{ cursor: "pointer" }}>Technical details: offer JSON</summary>
          <label className="label" htmlFor="offer" style={{ marginTop: 8, display: "block" }}>Merchant offer JSON</label>
          <textarea id="offer" aria-label="Merchant offer JSON" className="textarea mono" rows={4}
            value={offerText} onChange={(e) => applyOffer(e.target.value)} placeholder='{"cartMsg":"0x…","cartSig":"0x…","merchantPk":"0x…"}' />
        </details>
        <div className="actions">
          <button className="btn btn-primary" disabled={!offer || !signed} onClick={onAccept}>Accept offer</button>
        </div>
        {relayMsg && <p role="status" className="notice hash">{relayMsg}</p>}
        <Link className="notice" href="/">Back to home</Link>
      </section>

      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </main>
  );
}

type DraftView = MandateDraft;

export default function MandatePage() {
  return (
    <Suspense fallback={<main className="page"><p className="notice">Loading…</p></main>}>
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
