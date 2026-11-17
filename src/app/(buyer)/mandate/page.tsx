"use client";

import { useState } from "react";
import { toHex, type Hex } from "viem";
import { generateBuyerKey, signMandate, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, ROOT } from "@/lib/pq/keystore";
import { buildMandate, encodeMandate, type Mandate } from "@/lib/mandate/encode";
import { approveCeiling } from "@/lib/mandate/approve";
import type { MandateDraft } from "@/lib/mandate/schema";
import { verifyMessage } from "@/lib/pq/verify";
import { MessageBadge } from "@/components/MessageBadge";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const AGENT = process.env.NEXT_PUBLIC_AGENT_EVM as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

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
  const [approveTx, setApproveTx] = useState<string | null>(null);
  const [offerText, setOfferText] = useState("");
  const [offerVerified, setOfferVerified] = useState<boolean | null>(null);
  const [offer, setOffer] = useState<{ cartMsg: Hex; cartSig: Hex } | null>(null);
  const [relayMsg, setRelayMsg] = useState<string | null>(null);

  // Pesan penawaran dicek di browser. Tidak terverifikasi = tombol terima nonaktif. Keranjang palsu tetap ditolak kontrak.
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

  // Terima penawaran: kirim mandat bertanda tangan dan keranjang ke route relay. Jumlah dan penerima tidak diambil dari klien.
  async function onAccept() {
    if (!signed || !offer) return;
    setRelayMsg("Mengirim ke relay…");
    const res = await fetch("/api/relay/open-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mandateMsg: signed.mandateMsg, mandateSig: signed.mandateSig, buyerPk: signed.buyerPk, cartMsg: offer.cartMsg, cartSig: offer.cartSig }),
    });
    const body = await res.json().catch(() => ({}));
    setRelayMsg(`${res.status} ${body.status ?? body.error ?? ""}${body.reason ? " · " + body.reason : ""}`);
  }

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
      const tx = await approveCeiling({ token: FUSD, spender: mandate.escrow, amount: mandate.maxTotal, buyer: mandate.buyer });
      setApproveTx(tx);
    } catch (e) {
      const msg = e instanceof Error && e.message === "NO_WALLET" ? "Pasang wallet EVM (mis. MetaMask) untuk menyetujui plafon." : "Approve gagal atau ditolak.";
      setError(msg);
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <h1 className="text-2xl font-semibold">Mandat belanja</h1>

      <section className="space-y-2">
        <h2 className="font-medium">1. Kunci pembeli (ML-DSA-87)</h2>
        <button className="rounded border px-3 py-1" onClick={onMakeKey}>Buat kunci</button>
        {key && <p data-testid="key-status" className="text-sm">Kunci tersimpan di browser ini.</p>}
        {keyError && <p className="text-sm text-red-600">{keyError}</p>}
        <p className="text-xs text-neutral-500">
          Peringatan MVP: kunci privat disimpan di IndexedDB browser ini. Kalau data situs dihapus, kunci hilang.
          Kunci tidak pernah dikirim ke server.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">2. Perintah belanja</h2>
        <label className="block text-sm" htmlFor="prompt">Perintah belanja</label>
        <textarea id="prompt" aria-label="Perintah belanja" className="w-full rounded border p-2" rows={3}
          value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button className="rounded border px-3 py-1" onClick={onTranslate}>Terjemahkan</button>
      </section>

      {draft && (
        <section className="space-y-2">
          <h2 className="font-medium">3. Periksa semua field sebelum tanda tangan</h2>
          <label className="block text-sm" htmlFor="buyer">Alamat wallet pembeli</label>
          <input id="buyer" aria-label="Alamat wallet pembeli" className="w-full rounded border p-2 font-mono text-sm"
            value={buyer} onChange={(e) => setBuyer(e.target.value.trim())} placeholder="0x..." />
          <dl data-testid="draft" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt>Chain</dt><dd>{draft.chainId}</dd>
            <dt>Plafon total (satuan dasar)</dt><dd className="font-mono">{draft.maxTotal}</dd>
            <dt>Harga satuan maks</dt><dd className="font-mono">{draft.maxUnitPrice}</dd>
            <dt>Jumlah</dt><dd>{draft.quantity}</dd>
            <dt>Merchant yang diizinkan</dt><dd className="break-all font-mono">{draft.merchantAllowlist.join(", ") || "semua (kosong)"}</dd>
            <dt>Atribut wajib</dt><dd>{Object.entries(draft.requiredAttributes).map(([k, v]) => `${k}=${v}`).join(", ") || "-"}</dd>
            <dt>Kirim paling lambat (unix)</dt><dd>{draft.deliverBy}</dd>
            <dt>Kedaluwarsa (unix)</dt><dd>{draft.expiry}</dd>
            <dt>Nonce</dt><dd className="break-all font-mono text-xs">{draft.nonce}</dd>
          </dl>
          <button className="rounded border px-3 py-1" onClick={onSign}>Tanda tangani mandat</button>
          {signed && (
            <div data-testid="signature-status" className="space-y-1 text-sm">
              <p>Ditandatangani (ML-DSA-87, {signed.sigBytes} byte).</p>
              <p className="break-all font-mono text-xs">mandateMsg: {signed.mandateMsg.slice(0, 66)}…</p>
              <button className="rounded border px-3 py-1" onClick={onApprove}>Setujui plafon</button>
              {approveTx && <p className="break-all font-mono text-xs">approve tx: {approveTx}</p>}
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">4. Penawaran dari merchant</h2>
        <label className="block text-sm" htmlFor="offer">JSON penawaran merchant</label>
        <textarea id="offer" aria-label="JSON penawaran merchant" className="w-full rounded border p-2 font-mono text-xs" rows={4}
          value={offerText} onChange={(e) => onOfferChange(e.target.value)} placeholder='{"cartMsg":"0x…","cartSig":"0x…","merchantPk":"0x…"}' />
        <MessageBadge verified={offerVerified} />
        <button className="rounded border px-3 py-1 disabled:opacity-40" disabled={!offer || !signed} onClick={onAccept}>Terima penawaran</button>
        {relayMsg && <p className="break-all text-sm">{relayMsg}</p>}
      </section>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </main>
  );
}

function hexToBytes(h: Hex): Uint8Array {
  const s = h.slice(2);
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}
