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
import { BurnerApprove } from "@/components/BurnerApprove";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { OwlStatus } from "@/components/mascot/OwlStatus";
import { FloatingHeader } from "@/components/ui/FloatingHeader";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { InfoPopup } from "@/components/ui/InfoPopup";
import { TechnicalDetails } from "@/components/ui/TechnicalDetails";
import { fmtFusd, fmtFusdNumber } from "@/lib/chain/txstatus";
import { decodeCartLink, shortHex } from "@/lib/format";
import s from "./mandate.module.css";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const AGENT = process.env.NEXT_PUBLIC_AGENT_EVM as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

type Signed = { mandateMsg: Hex; mandateSig: Hex; buyerPk: Hex; sigBytes: number };
type Offer = { cartMsg: Hex; cartSig: Hex; merchantPk: Hex };

const TABS = [
  { key: "buyer", label: "Buyer", href: "/mandate" },
  { key: "merchant", label: "Merchant", href: "/dashboard" },
  { key: "orders", label: "Orders", href: "/order" },
];

// Satu langkah wizard. Selesai = ringkas dengan tombol Edit. Terkunci = tidak bisa diisi.
function Step({
  n,
  title,
  state,
  summary,
  children,
  reaction,
}: {
  n: number;
  title: string;
  state: "done" | "now" | "locked";
  summary?: string;
  children?: React.ReactNode;
  reaction?: React.ReactNode;
}) {
  if (state === "done") {
    return (
      <details className={s.done}>
        <summary>
          <span className={s.check} aria-hidden="true">✓</span>
          <span className={s.stepTitle}>{title}</span>
          {summary && <span className={s.stepSummary}>{summary}</span>}
          {reaction}
          <span className={s.edit}>Edit</span>
        </summary>
        <div className={s.doneBody}>{children}</div>
      </details>
    );
  }
  if (state === "locked") {
    return (
      <div className={s.locked} aria-disabled="true">
        <span className={s.stepNum}>{n}</span>
        <span className={s.stepTitle}>{title}</span>
        <span className={s.lockNote}>{summary}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </div>
    );
  }
  return (
    <section className={s.now} aria-labelledby={`step-${n}`}>
      <header className={s.nowHead}>
        <Chip tone="dark">NOW · {n}</Chip>
        <h2 id={`step-${n}`} className={s.nowTitle}>{title}</h2>
      </header>
      {children}
    </section>
  );
}

function MandatePageInner() {
  const search = useSearchParams();
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [buyer, setBuyer] = useState("");
  const [draft, setDraft] = useState<DraftView | null>(null);
  const [translating, setTranslating] = useState(false);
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

  // Owl memeluk selama menunggu agen; selesai atau gagal, status ikut berubah.
  async function onTranslate() {
    setTranslating(true);
    try {
      await translate();
    } finally {
      setTranslating(false);
    }
  }

  async function translate() {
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

  // Tampilan wizard: hanya susunan, semua aksi di atas tidak berubah.
  const stepKey = key ? "done" : "now";
  const stepDraft = !key ? "locked" : draft ? "done" : "now";
  const stepSign = !draft ? "locked" : signed ? "done" : "now";
  const stepApprove = !signed ? "locked" : "now";
  const stepAccept = !signed ? "locked" : "now";
  const current = !key ? 1 : !draft ? 2 : !signed ? 3 : 4;
  const attrs = draft ? Object.entries(draft.requiredAttributes).map(([k, v]) => `${k}=${v}`).join(", ") : "";

  return (
    <>
      <FloatingHeader
        active="buyer"
        tabs={TABS}
        wallet={<span className={s.walletPill}>{buyer && ADDR.test(buyer) ? shortHex(buyer) : "No burner yet"}</span>}
      />

      <main className={s.page}>
        <header className={s.intro}>
          <p className={s.eyebrow}>Buyer · step {current} of 5</p>
          <h1 className={s.h1}>Set the limits.</h1>
          <p className={s.accent}>Then let the agent shop.</p>
        </header>

        <div className={s.layout}>
          <div className={s.steps}>
            <Step n={1} title="Burner key" state={stepKey} summary="Key ready · stored in this browser">
              <p className={s.hint}>The key is created in this browser. Nothing is sent to the server except signed messages.</p>
              <div className={s.actions}>
                <Button onClick={onMakeKey}>Create key</Button>
              </div>
              {key && <p data-testid="key-status" className={s.notice}>Key saved in this browser.</p>}
              {keyError && <p className={s.noticeError}>{keyError}</p>}
              <p className={s.noticeWarn}>
                MVP warning: the private key is stored in this browser&apos;s IndexedDB. If site data is cleared, the key is lost. The key is never sent to the server.
              </p>
            </Step>

            <Step n={2} title="Instruction" state={stepDraft} summary={prompt ? `“${prompt.slice(0, 60)}”` : "Describe the purchase"}>
              <label className={s.label} htmlFor="prompt">Shopping request</label>
              <textarea id="prompt" aria-label="Shopping request" className={s.field} rows={3}
                value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <div className={s.actions}>
                <Button onClick={onTranslate} disabled={!key}>Translate</Button>
                {translating && <OwlStatus state="waiting" size={40} />}
              </div>
            </Step>

            <Step n={3} title="Check what the agent drafted" state={stepSign} summary="Signed in your browser with ML-DSA-87"
              reaction={signed ? <OwlStatus state="ok" size={32} /> : undefined}>
              {draft && (
                <>
                  <div className={s.draftRow}>
                    <OwlStatus size={40} className={s.draftAvatar} />
                    <p data-testid="draft" className={s.sentence}>
                      Buy <span className={s.val}>{draft.quantity} item{draft.quantity === 1 ? "" : "s"}</span> for at most{" "}
                      <span className={s.val}>{fmtFusd(BigInt(draft.maxTotal))}</span> only from{" "}
                      <span className={s.val}>{draft.merchantAllowlist.map((a) => shortHex(a)).join(", ")}</span>, must be{" "}
                      <span className={s.val}>{attrs || "any"}</span>, ship by{" "}
                      <span className={s.val}><LocalTime unix={draft.deliverBy} /></span>. Offer valid until{" "}
                      <span className={s.val}><LocalTime unix={draft.expiry} /></span>.
                    </p>
                  </div>

                  <label className={s.label} htmlFor="buyer">Buyer wallet address</label>
                  <input id="buyer" aria-label="Buyer wallet address" className={`${s.field} ${s.mono}`}
                    value={buyer} onChange={(e) => setBuyer(e.target.value.trim())} placeholder="0x..." />
                  <BurnerPanel token={FUSD} onBuyer={(a) => setBuyer(a)} />

                  <div className={s.signRow}>
                    <span className={s.signed}>
                      {signed ? "Signed in your browser with ML-DSA-87" : "Nothing is signed yet"}
                      <InfoPopup label="What is ML-DSA-87?">
                        <strong className={s.popTitle}>What is ML-DSA-87?</strong>
                        A post-quantum signature. Your key never leaves this browser.
                      </InfoPopup>
                    </span>
                    <div className={s.actions}>
                      <Button variant="ghost" onClick={onTranslate}>Ask agent to redo</Button>
                      <Button onClick={onSign} arrow>Sign mandate</Button>
                    </div>
                  </div>

                  {signed && (
                    <div data-testid="signature-status" className={s.signedBox}>
                      <p className={s.notice}>Signed (ML-DSA-87, {signed.sigBytes} bytes).</p>
                      <p><HashValue value={signed.mandateMsg} label="mandateMsg" /></p>
                    </div>
                  )}

                  <TechnicalDetails>
                    <dl className={s.fields}>
                      <dt>Total cap</dt><dd>{fmtFusd(BigInt(draft.maxTotal))}</dd>
                      <dt>Max unit price</dt><dd>{fmtFusd(BigInt(draft.maxUnitPrice))}</dd>
                      <dt>Quantity</dt><dd>{draft.quantity}</dd>
                      <dt>Allowed merchants</dt><dd>{draft.merchantAllowlist.map((a) => <HashValue key={a} value={a} />)}</dd>
                      <dt>Required attributes</dt><dd>{attrs || "-"}</dd>
                      <dt>Ship by</dt><dd><LocalTime unix={draft.deliverBy} /></dd>
                      <dt>Expires</dt><dd><LocalTime unix={draft.expiry} /></dd>
                      <dt>Nonce</dt><dd><HashValue value={draft.nonce} /></dd>
                    </dl>
                  </TechnicalDetails>
                </>
              )}
            </Step>

            <Step n={4} title="Approve escrow" state={stepApprove} summary="Opens after you sign">
              <p className={s.hint}>
                Approve the fUSD cap to escrow from the burner wallet. Its EVM address must be the buyer in your signed mandate, and the EVM window must be open.
              </p>
              {mandate && FUSD && ESCROW && (
                <BurnerApprove token={FUSD} spender={ESCROW} amount={mandate.maxTotal} signedBuyer={mandate.buyer} />
              )}
            </Step>

            <Step n={5} title="Accept merchant offer" state={stepAccept} summary="Opens after approval">
              <label className={s.label} htmlFor="link">Cart link or code</label>
              <input id="link" aria-label="Cart link or code" className={`${s.field} ${s.mono}`} value={linkInput}
                onChange={(e) => onLinkPaste(e.target.value)} placeholder="Paste the link from the merchant" />
              <MessageBadge verified={offerVerified} />
              <TechnicalDetails>
                <label className={s.label} htmlFor="offer">Merchant offer JSON</label>
                <textarea id="offer" aria-label="Merchant offer JSON" className={`${s.field} ${s.mono}`} rows={4}
                  value={offerText} onChange={(e) => applyOffer(e.target.value)} placeholder='{"cartMsg":"0x…","cartSig":"0x…","merchantPk":"0x…"}' />
              </TechnicalDetails>
              <div className={s.actions}>
                <Button onClick={onAccept} disabled={!offer || !signed} arrow>Accept offer</Button>
              </div>
              {relayMsg && <p role="status" className={`${s.notice} ${s.mono}`}>{relayMsg}</p>}
            </Step>
          </div>

          <aside className={s.aside} aria-label="Spending limit">
            <div className={s.spend}>
              <p className={s.spendLabel}>Most the agent can spend</p>
              <p className={s.spendNum}>
                <span>{draft ? fmtFusdNumber(BigInt(draft.maxTotal)) : "0.00"}</span>
                <span className={s.spendUnit}>fUSD</span>
              </p>
              <p className={s.spendCaption}>0.00 spent · funds stay in your wallet until you accept</p>
            </div>

            <details className={s.limits}>
              <summary>
                <span>What the agent can&apos;t do</span>
                <span className={s.limitsMeta}>4 hard limits · tap to see</span>
              </summary>
              <ul className={s.limitList}>
                <li>Cannot pay more than the signed total cap (escrow, A1).</li>
                <li>Cannot change the price or attributes of a signed cart (escrow, A3).</li>
                <li>Cannot reuse an old cart or nonce (escrow, A4).</li>
                <li>Cannot choose the recipient: escrow pays only the merchant in the signed cart.</li>
              </ul>
            </details>

            <div className={s.warn}>
              <Chip tone="warn">Testnet burner wallet only</Chip>
            </div>
          </aside>
        </div>

        <div className={s.foot}>
          {error && (
            <div className={s.errorRow}>
              <OwlStatus state="fail" size={32} />
              <p role="alert" className={s.noticeError}>{error}</p>
            </div>
          )}
          <Link className={s.back} href="/">Back to home</Link>
        </div>
      </main>
    </>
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
