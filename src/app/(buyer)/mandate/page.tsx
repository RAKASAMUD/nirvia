"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { keccak256, toHex, type Hex } from "viem";
import { generateBuyerKey, signMandate, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, ROOT } from "@/lib/pq/keystore";
import { buildMandate, encodeMandate, type Mandate } from "@/lib/mandate/encode";
import type { MandateDraft } from "@/lib/mandate/schema";
import { checkOffer, type Offer } from "@/lib/mandate/offer-check";
import { QUICK_REPLIES } from "@/lib/agent/facts";
import { MessageBadge } from "@/components/MessageBadge";
import { BurnerPanel } from "@/components/BurnerPanel";
import { BurnerApprove } from "@/components/BurnerApprove";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { OwlStatus } from "@/components/mascot/OwlStatus";
import { AppHeader, WalletPill } from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import { InfoPopup } from "@/components/ui/InfoPopup";
import { TechnicalDetails } from "@/components/ui/TechnicalDetails";
import { fmtFusd, fmtFusdNumber } from "@/lib/chain/txstatus";
import { decodeCartLink, shortHex } from "@/lib/format";
import { StepBox } from "./StepBox";
import s from "./chat.module.css";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const AGENT = process.env.NEXT_PUBLIC_AGENT_EVM as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

type Signed = { mandateMsg: Hex; mandateSig: Hex; buyerPk: Hex; sigBytes: number };
type Proposal = {
  merchant: string; total: string; unitPrice: string; qty: number; attributesHash: string; shipBy: number;
  reason: string; sku: string; title?: string; attributes?: Record<string, string>; merchantName?: string;
};
type Kind = "user" | "agent" | "note" | "key" | "draft" | "product" | "approve" | "cartreq" | "verified";
type Item = { id: number; kind: Kind; text?: string; cta?: "key" };
type ReqState = "idle" | "sending" | "waiting" | "received" | "error" | "timeout";

const GREETING = "Hi, I’m your Nirvia agent. I can answer questions and draft a mandate. I can’t sign, pay, or decide disputes: you do that with the buttons.";
const BUSY_TEXT = "The AI provider is busy or unavailable right now. The quick questions below still work, and nothing was changed.";

// Pertanyaan atau permintaan belanja? Aturan tetap (tanpa LLM): tanda tanya atau kata tanya di depan = pertanyaan.
function looksLikeQuestion(t: string): boolean {
  return /\?\s*$/.test(t) || /^(what|how|why|can|could|does|do|is|are|will|who|when|where|which|should|apa|bagaimana|kenapa|bisa|apakah|berapa)\b/i.test(t.trim());
}

function MandatePageInner() {
  const search = useSearchParams();
  const [items, setItems] = useState<Item[]>([
    { id: 0, kind: "agent", text: GREETING },
    { id: 1, kind: "key" },
  ]);
  const nextId = useRef(2);
  const endRef = useRef<HTMLDivElement>(null);
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<null | "parse" | "chat">(null);
  const [redo, setRedo] = useState(false);
  const [buyer, setBuyer] = useState("");
  const [draft, setDraft] = useState<MandateDraft | null>(null);
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [signed, setSigned] = useState<Signed | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [pickState, setPickState] = useState<"idle" | "loading" | "error">("idle");
  const [approved, setApproved] = useState(false);
  const [showQuick, setShowQuick] = useState(false);
  const [needApprove, setNeedApprove] = useState(false);
  const [reqId, setReqId] = useState<string | null>(null);
  const [reqState, setReqState] = useState<ReqState>("idle");
  const [offerRaw, setOfferRaw] = useState<Offer | null>(null);
  const [offerText, setOfferText] = useState("");
  const [linkInput, setLinkInput] = useState("");
  const [relayMsg, setRelayMsg] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [approveTx, setApproveTx] = useState<Hex | null>(null);
  const shownVerified = useRef(false);

  const add = (kind: Kind, t?: string, cta?: "key") => setItems((l) => [...l, { id: nextId.current++, kind, text: t, cta }]);
  const drop = (...kinds: Kind[]) => setItems((l) => l.filter((i) => !kinds.includes(i.kind)));

  // Jaga posisi: pesan baru selalu terlihat. Gerak halus hanya bila pengguna tidak meminta reduced motion.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    endRef.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [items.length]);

  // Keranjang dari tautan (?cart=) tetap diterima. Dicek ulang setelah mandat ditandatangani.
  useEffect(() => {
    const c = search.get("cart");
    if (c) applyOffer(decodeCartLink(c) ? JSON.stringify(decodeCartLink(c)) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mandateView = useMemo(
    () =>
      signed && draft
        ? { mandateMsg: signed.mandateMsg, allowlist: draft.merchantAllowlist, maxTotal: BigInt(draft.maxTotal), maxUnitPrice: BigInt(draft.maxUnitPrice), quantity: draft.quantity }
        : null,
    [signed, draft],
  );
  const check = useMemo(() => (offerRaw ? checkOffer(offerRaw, mandateView) : null), [offerRaw, mandateView]);
  const problems = useMemo(() => {
    if (!check) return [];
    const p = [...check.problems];
    if (proposal && check.attributesHash && check.attributesHash.toLowerCase() !== proposal.attributesHash.toLowerCase()) p.push("The cart attributes differ from the product you were shown.");
    return p;
  }, [check, proposal]);
  const verified = check ? check.sigOk && problems.length === 0 : null;

  // Kartu "Cart verified" muncul sekali, saat ada penawaran dan mandat sudah ditandatangani.
  useEffect(() => {
    if (offerRaw && signed && !shownVerified.current) {
      shownVerified.current = true;
      add("agent", "A cart came back from the merchant. I checked the signature and your limits in this browser. You decide whether to accept.");
      add("verified");
    }
  }, [offerRaw, signed]);

  // Polling antrean permintaan keranjang sampai merchant menandatangani. Hanya membaca data publik.
  const applyRef = useRef<(t: string) => void>(() => undefined);
  useEffect(() => {
    if (reqState !== "waiting" || !reqId) return;
    let n = 0;
    const t = setInterval(async () => {
      if (++n > 200) {
        clearInterval(t);
        setReqState("timeout");
        return;
      }
      try {
        const r = await fetch(`/api/cart-requests?id=${reqId}`);
        if (!r.ok) return;
        const b = await r.json();
        if (b.request?.cart) {
          clearInterval(t);
          setReqState("received");
          applyRef.current(JSON.stringify(b.request.cart));
        }
      } catch {
        /* coba lagi pada putaran berikutnya */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [reqState, reqId]);

  async function onMakeKey() {
    setKeyError(null);
    try {
      const existing = await loadKey(ROOT);
      const k = existing ?? generateBuyerKey();
      if (!existing) await saveKey(k, ROOT);
      setKey(k);
      add("agent", "Key ready. Tell me what to buy, for example: a white t-shirt size M under 3 fUSD.");
    } catch {
      setKeyError("Key storage in this browser is unavailable (private mode or blocked site data).");
    }
  }

  async function send(raw: string) {
    const t = raw.trim();
    if (!t || busy) return;
    setText("");
    add("user", t);
    const question = looksLikeQuestion(t);
    if (!key && !question) return add("agent", "Press Create key in the card above first. Then tell me what to buy.", "key");
    if (key && (redo || (!draft && !question))) return doParse(t);
    return doChat(t);
  }

  // Pesan belanja diproses /api/agent/parse. Hasilnya hanya draf; tidak ada tanda tangan di sini.
  async function doParse(t: string) {
    setBusy("parse");
    try {
      const res = await fetch("/api/agent/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        add(
          "note",
          body.error === "LLM_BUSY" ? "The AI provider is busy. Try again in a few minutes. No mandate was created."
          : res.status === 503 ? "The agent is not available (LLM not configured). No mandate was created."
          : `I could not make a mandate from that (${body.error ?? res.status}). Try naming the item, size, and the most you will pay.`,
        );
        return;
      }
      drop("draft", "product", "approve", "cartreq", "verified");
      shownVerified.current = false;
      setSigned(null);
      setMandate(null);
      setProposal(null);
      setApproved(false);
      setReqState("idle");
      setReqId(null);
      setRedo(false);
      setDraft(body.draft as MandateDraft);
      add("agent", "Here is the mandate I drafted. Check every value, then sign it yourself. I cannot sign or pay for you.");
      add("draft");
    } finally {
      setBusy(null);
    }
  }

  // Tanya jawab lewat /api/agent/chat. Jawabannya hanya teks. Tidak ada aksi yang bisa dipicu dari jawaban.
  async function doChat(t: string) {
    setBusy("chat");
    try {
      const res = await fetch("/api/agent/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && typeof body.answer === "string") add("agent", body.answer);
      else add("note", BUSY_TEXT);
    } catch {
      add("note", BUSY_TEXT);
    } finally {
      setBusy(null);
    }
  }

  // Tombol cepat: jawaban teks tetap, tanpa LLM dan tanpa jaringan.
  function quick(id: string) {
    const q = QUICK_REPLIES.find((x) => x.id === id);
    if (!q) return;
    add("user", q.label);
    add("agent", q.answer);
  }

  function onRedo() {
    setRedo(true);
    add("agent", "Sure. Tell me what to change and I will draft it again. Nothing is signed.");
  }

  function onSign() {
    setSignError(null);
    if (!draft || !key) return setSignError("Create a key and describe a purchase first.");
    if (!ESCROW || !AGENT) return setSignError("Escrow or agent address is not configured.");
    if (!ADDR.test(buyer)) return setSignError("Enter the buyer wallet address (0x + 40 hex).");
    const m = buildMandate(draft, { escrow: ESCROW, buyer: buyer as Hex, agent: AGENT, buyerPk: key.publicKey });
    const bytes = encodeMandate(m);
    const sig = signMandate(key.secretKey, hexToBytes(bytes));
    setMandate(m);
    setSigned({ mandateMsg: bytes, mandateSig: toHex(sig), buyerPk: toHex(key.publicKey), sigBytes: sig.length });
    add("agent", "Mandate signed in your browser. Now I will look for a matching product in the catalog.");
    add("product");
    void pick(draft);
  }

  // /api/agent/select: usulan produk dari katalog. Hanya usulan; harga dan atribut dicek ulang di server dan di sini.
  async function pick(d: MandateDraft) {
    setPickState("loading");
    try {
      const res = await fetch("/api/agent/select", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mandate: d }) });
      const body = await res.json().catch(() => ({}));
      const p = body.proposal as Proposal | undefined;
      if (!res.ok || !p) {
        setPickState("error");
        add(
          "note",
          body.error === "NO_MATCHING_ITEM" ? "No catalog item matches your attributes. Ask to redo the mandate with different values."
          : body.error === "EXCEEDS_MANDATE" ? "The best match costs more than your cap. Nothing was changed."
          : res.status === 503 ? BUSY_TEXT
          : "I could not pick a product. You can try again.",
        );
        return;
      }
      // Penerima hanya dari allowlist yang kamu tandatangani, bukan dari jawaban agent.
      if (!d.merchantAllowlist.some((a) => a.toLowerCase() === p.merchant.toLowerCase())) {
        setPickState("error");
        add("note", "The product came from a merchant that is not in your mandate, so I ignored it.");
        return;
      }
      setProposal(p);
      setPickState("idle");
      add("agent", "Found one. Next, set up your wallet and let the escrow hold your fUSD. Then ask the shop for a cart.");
      add("approve");
      add("cartreq");
    } catch {
      setPickState("error");
      add("note", "I could not reach the catalog. You can try again.");
    }
  }

  // Permintaan keranjang ke merchant. Hanya data publik yang dikirim ke antrean server.
  async function requestCart() {
    if (!proposal || !signed) return;
    setReqState("sending");
    try {
      const res = await fetch("/api/cart-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          merchant: proposal.merchant, intentHash: keccak256(signed.mandateMsg), sku: proposal.sku, title: proposal.title,
          qty: proposal.qty, total: proposal.total, unitPrice: proposal.unitPrice, attributes: draft?.requiredAttributes ?? {}, shipBy: proposal.shipBy,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.id !== "string") return setReqState("error");
      setReqId(body.id);
      setReqState("waiting");
      add("agent", "Request sent. The merchant signs the cart in their own dashboard, and it shows up here when they do.");
    } catch {
      setReqState("error");
    }
  }

  // Penawaran dicek di browser. Tidak terverifikasi = tombol terima nonaktif. Keranjang palsu tetap ditolak kontrak.
  function applyOffer(t: string) {
    setOfferText(t);
    setRelayMsg(null);
    try {
      const o = JSON.parse(t) as Offer;
      setOfferRaw(o && typeof o.cartMsg === "string" && typeof o.cartSig === "string" && typeof o.merchantPk === "string" ? o : null);
    } catch {
      setOfferRaw(null);
    }
  }
  applyRef.current = applyOffer;

  // Terima tautan atau kode keranjang (dengan atau tanpa URL lengkap).
  function onLinkPaste(raw: string) {
    setLinkInput(raw);
    let code = raw.trim();
    try {
      code = new URL(code).searchParams.get("cart") ?? code;
    } catch {
      /* bukan URL: pakai teks apa adanya */
    }
    const obj = code ? decodeCartLink(code) : null;
    if (obj) applyOffer(JSON.stringify(obj));
    else if (code) applyOffer(code);
  }

  // Jumlah dan penerima tidak diambil dari klien. Kirim hanya pesan bertanda tangan.
  async function onAccept() {
    if (!signed || !offerRaw || !verified) return;
    if (!approved) {
      setNeedApprove(true);
      setRelayMsg(null);
      return;
    }
    setNeedApprove(false);
    setRelayMsg("Sending to relay…");
    const res = await fetch("/api/relay/open-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mandateMsg: signed.mandateMsg, mandateSig: signed.mandateSig, buyerPk: signed.buyerPk, cartMsg: offerRaw.cartMsg, cartSig: offerRaw.cartSig }),
    });
    const body = await res.json().catch(() => ({}));
    setRelayMsg(`${body.status ?? body.error ?? res.status}${body.reason ? " · " + body.reason : ""}`);
    if (res.ok && body.status === "ok") setAccepted(true);
  }

  const current = !key ? 1 : !draft ? 2 : !signed ? 3 : !approved ? 4 : 5;
  const attrs = draft ? Object.entries(draft.requiredAttributes).map(([k, v]) => `${k}=${v}`).join(", ") : "";
  const placeholder = !key ? "Ask the agent anything…" : !draft || redo ? "Describe what to buy, or ask a question…" : "Ask the agent anything…";

  function renderCard(kind: Kind) {
    if (kind === "key")
      return (
        <div className={s.card}>
          <span className={s.eyebrow}>STEP 1</span>
          <p className={s.keyTitle}>Create your signing key</p>
          <div className={s.actions}>
            <Button onClick={onMakeKey} disabled={!!key}>{key ? "Key ready" : "Create key"}</Button>
          </div>
          {key && <p data-testid="key-status" className={s.note}>Key saved in this browser.</p>}
          {keyError && <p className={s.error} role="alert">{keyError}</p>}
          <p className={s.mutedNote}>Stays in this browser. Clearing site data deletes it.</p>
        </div>
      );

    // Setelah keranjang diverifikasi, langkah yang sudah lewat jadi baris ringkas.
    const collapsed = items.some((i) => i.kind === "verified");
    if (kind === "draft" && draft && signed && collapsed)
      return (
        <div className={s.doneRow} data-testid="mandate-signed-row">
          <span className={s.doneLeft}>
            <span className={s.doneCheck} aria-hidden="true">✓</span>
            <span>Mandate signed · at most {fmtFusd(BigInt(draft.maxTotal))}{attrs ? ` · ${attrs.replace(/=/g, " ")}` : ""} · ship by <LocalTime unix={draft.deliverBy} /></span>
          </span>
          <span className={s.doneMeta}>ML-DSA-87</span>
        </div>
      );

    if (kind === "approve" && mandate && approved && collapsed)
      return (
        <div className={s.doneRow} data-testid="escrow-approved-row">
          <span className={s.doneLeft}>
            <span className={s.doneCheck} aria-hidden="true">✓</span>
            <span>Escrow approved for {fmtFusd(mandate.maxTotal)}</span>
          </span>
          {approveTx && <span className={s.doneMeta}><HashValue value={approveTx} label="tx" /></span>}
        </div>
      );

    if (kind === "draft" && draft)
      return (
        <div className={`${s.card} ${s.cardStrong}`}>
          <span className={s.eyebrow}>MANDATE DRAFT</span>
          <p data-testid="draft" className={s.sentence}>
            Buy <span className={s.val}>{draft.quantity} item{draft.quantity === 1 ? "" : "s"}</span> for at most{" "}
            <span className={s.val}>{fmtFusd(BigInt(draft.maxTotal))}</span> only from{" "}
            <span className={s.val}>{draft.merchantAllowlist.map((a) => shortHex(a)).join(", ")}</span>, must be{" "}
            <span className={s.val}>{attrs || "any"}</span>, ship by{" "}
            <span className={s.val}><LocalTime unix={draft.deliverBy} /></span>. Offer valid until{" "}
            <span className={s.val}><LocalTime unix={draft.expiry} /></span>.
          </p>

          <label className={s.label} htmlFor="buyer">Buyer wallet address</label>
          <input id="buyer" aria-label="Buyer wallet address" className={`${s.field} ${s.mono}`} value={buyer} disabled={!!signed}
            onChange={(e) => setBuyer(e.target.value.trim())} placeholder="0x…" />
          <BurnerPanel token={FUSD} onBuyer={(a) => setBuyer(a)} buyerNow={buyer} />

          {!signed && (
            <div className={s.actions}>
              <Button onClick={onSign} arrow>Sign mandate</Button>
              <Button variant="ghost" onClick={onRedo}>Ask to redo</Button>
              <span className={s.note}>
                Signed in your browser with a quantum-safe signature
                <InfoPopup label="What is a quantum-safe signature?">
                  <strong className={s.popTitle}>Quantum-safe signature</strong>
                  A signature that future quantum computers cannot forge (ML-DSA-87). Your key never leaves this browser.
                </InfoPopup>
              </span>
            </div>
          )}
          {signError && <p className={s.error} role="alert">{signError}</p>}
          {signed && (
            <div data-testid="signature-status" className={s.signedBox}>
              <OwlStatus state="ok" size={32} />
              <div>
                <p className={s.cardText}>Signed (ML-DSA-87, {signed.sigBytes} bytes).</p>
                <p className={s.note}><HashValue value={signed.mandateMsg} label="mandateMsg" /></p>
              </div>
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
        </div>
      );

    if (kind === "product")
      return (
        <div className={s.card} data-testid="product-card">
          <span className={s.eyebrow}>MATCHING PRODUCT</span>
          {pickState === "loading" && <p role="status" className={s.cardText}>Looking through the catalog…</p>}
          {proposal && (
            <>
              <p className={s.productTitle}>{proposal.title ?? proposal.sku}</p>
              <p className={s.cardText}>
                {proposal.merchantName ?? "Merchant"} · <span className={s.mono}>{shortHex(proposal.merchant)}</span>
              </p>
              <p className={`${s.money} ${s.price}`}>
                {fmtFusdNumber(BigInt(proposal.total))} <span className={s.unit}>fUSD</span>
                <span className={s.note}> · {proposal.qty} × {fmtFusd(BigInt(proposal.unitPrice))}</span>
              </p>
              {proposal.attributes && (
                <p className={s.chips}>
                  {Object.entries(proposal.attributes).map(([k, v]) => <span key={k} className={s.chip}>{k}={v}</span>)}
                </p>
              )}
              <p className={s.note}>Agent note (from the model, not checked by the contract): {proposal.reason}</p>
            </>
          )}
          {pickState === "error" && draft && (
            <div className={s.actions}><Button variant="secondary" onClick={() => void pick(draft)}>Try again</Button></div>
          )}
        </div>
      );

    if (kind === "approve" && mandate && FUSD && ESCROW)
      return (
        <div className={s.card}>
          <span className={s.eyebrow}>APPROVE ESCROW</span>
          <p className={s.cardText}>
            Let the escrow hold up to your cap. Your money moves only when you accept the cart.
          </p>
          <BurnerApprove token={FUSD} spender={ESCROW} amount={mandate.maxTotal} signedBuyer={mandate.buyer} onApproved={(h) => { setApproveTx(h); setApproved(true); setNeedApprove(false); }} />
        </div>
      );

    if (kind === "cartreq")
      return (
        <div className={s.card} data-testid="cart-request-card">
          <span className={s.eyebrow}>ASK THE MERCHANT</span>
          <p className={s.cardText}>
            The merchant signs the cart themselves in their dashboard. Only public data goes to the request queue: the mandate hash, item, quantity, price, and attributes.
          </p>
          <div className={s.actions}>
            <Button onClick={requestCart} arrow disabled={!proposal || reqState === "sending" || reqState === "waiting" || reqState === "received"}>
              {reqState === "waiting" || reqState === "received" ? "Request sent" : "Request cart"}
            </Button>
          </div>
          {reqState === "waiting" && <p role="status" className={s.note} data-testid="cart-waiting">Waiting for the merchant to sign… request <span className={s.mono}>{reqId?.slice(0, 8)}</span></p>}
          {reqState === "timeout" && <p className={s.error}>No answer yet. You can paste a cart link below if the merchant sent one.</p>}
          {reqState === "error" && <p className={s.error} role="alert">The request could not be sent. You can paste a cart link below instead.</p>}

          <label className={s.label} htmlFor="link">Or paste a cart link or code</label>
          <input id="link" aria-label="Cart link or code" className={`${s.field} ${s.mono}`} value={linkInput}
            onChange={(e) => onLinkPaste(e.target.value)} placeholder="Paste the link from the merchant" />
          <TechnicalDetails>
            <label className={s.label} htmlFor="offer">Merchant offer JSON</label>
            <textarea id="offer" aria-label="Merchant offer JSON" className={`${s.field} ${s.mono}`} rows={4}
              value={offerText} onChange={(e) => applyOffer(e.target.value)} placeholder='{"cartMsg":"0x…","cartSig":"0x…","merchantPk":"0x…"}' />
          </TechnicalDetails>
        </div>
      );

    if (kind === "verified") {
      const full = !!(check?.sigOk && check.total !== undefined && check.qty !== undefined && check.merchant);
      const has = (msg: string) => problems.includes(msg);
      const checks: { label: string; ok: boolean | null; value: ReactNode }[] = [];
      if (full && check && draft) {
        const sameAttrs = proposal && check.attributesHash ? check.attributesHash.toLowerCase() === proposal.attributesHash.toLowerCase() : null;
        const inTime = check.shipBy !== undefined ? check.shipBy <= BigInt(draft.deliverBy) : null;
        checks.push(
          { label: "Store is in your mandate", ok: !has("The merchant in this cart is not in your mandate."), value: shortHex(check.merchant ?? "") },
          {
            label: "Price under your limit",
            ok: !has("The cart total is above your cap.") && !has("The unit price is above your cap."),
            value: `${fmtFusdNumber(check.total ?? 0n)} ≤ ${fmtFusdNumber(BigInt(draft.maxTotal))}`,
          },
          { label: "Attributes match", ok: sameAttrs, value: attrs ? attrs.replace(/=/g, " = ") : "-" },
          { label: "Ships in time", ok: inTime, value: check.shipBy !== undefined ? <>by <LocalTime unix={Number(check.shipBy)} /></> : "-" },
        );
      }
      const title = proposal?.title ?? proposal?.sku;
      const store = proposal?.merchantName ? `${proposal.merchantName} · ${shortHex(check?.merchant ?? proposal.merchant)}` : shortHex(check?.merchant ?? "");
      return (
        <div className={`${s.card} ${verified ? s.cardStrong : ""}`} data-testid="verified-card">
          <div className={s.verifiedHead}>
            <span className={s.eyebrow}>{verified ? "CART VERIFIED" : "CART NOT VERIFIED"}</span>
            <MessageBadge
              verified={check ? verified : null}
              reason={check && !check.sigOk ? "signature does not match the message" : problems[0]}
            />
          </div>
          {full && check && (
            <div className={s.productRow}>
              <div className={s.productInfo}>
                <p className={s.productTitle}>{title ?? "Cart from the merchant"}</p>
                <p className={s.note}>{store} · qty {check.qty}</p>
              </div>
              <p className={`${s.money} ${s.price}`}>
                {fmtFusdNumber(check.total ?? 0n)} <span className={s.unit}>fUSD</span>
              </p>
            </div>
          )}
          {checks.length > 0 && (
            <ul className={s.checkList} aria-label="Checks">
              {checks.map((c) => (
                <li key={c.label} className={s.checkRow}>
                  <span className={s.checkLeft}>
                    <span className={c.ok === false ? s.checkBad : s.checkOk} aria-hidden="true">{c.ok === false ? "✕" : c.ok === null ? "–" : "✓"}</span>
                    {c.label}
                  </span>
                  <span className={s.checkVal}>{c.value}</span>
                </li>
              ))}
            </ul>
          )}
          {problems.map((p) => <p key={p} className={s.error}>{p}</p>)}
          {declined ? (
            <p className={s.note} role="status">Offer declined. Nothing was locked in escrow.</p>
          ) : (
            <div className={s.actions}>
              <Button onClick={onAccept} disabled={!verified || accepted} arrow>
                {accepted ? "Offer accepted" : full && check?.total !== undefined ? `Accept and lock ${fmtFusdNumber(check.total)} fUSD` : "Accept offer"}
              </Button>
              {!accepted && <Button variant="ghost" onClick={() => setDeclined(true)}>Decline</Button>}
              <span className={`${s.note} ${s.grow}`}>The escrow pays only the store in this signed cart.</span>
            </div>
          )}
          {needApprove && !accepted && <p role="alert" className={s.error}>One step first: scroll up and press &quot;Approve fUSD to escrow&quot;. Then press Accept again.</p>}
          {relayMsg && <p role="status" className={`${s.note} ${s.mono}`}>{relayMsg}</p>}
        </div>
      );
    }

    return null;
  }

  return (
    <div className={`app-shell ${s.shell}`}>
      <AppHeader wallet={<WalletPill>{buyer && ADDR.test(buyer) ? shortHex(buyer) : "No wallet yet"}</WalletPill>} />

      <main className={s.workspace}>
        <div className={s.side}>
          <aside className={s.aside} aria-label="Spending limit">
            <div className={s.spend}>
              <p className={s.spendLabel}>MOST THE AGENT CAN SPEND</p>
              <p className={s.spendNum}>
                <span className={s.money}>{draft ? fmtFusdNumber(BigInt(draft.maxTotal)) : "0.00"}</span>
                <span className={`${s.money} ${s.spendUnit}`}>fUSD</span>
              </p>
              <p className={s.spendCaption}>Testnet only · fUSD has zero value</p>
            </div>
          </aside>
            <StepBox current={current} finished={accepted} />
        </div>

        <section className={s.chat} aria-label="Chat with the agent">
          <ol className={s.log} aria-live="polite" aria-relevant="additions">
            {items.map((it) => {
              if (it.kind === "user")
                return <li key={it.id} className={s.userRow}><p className={s.userBubble}>{it.text}</p></li>;
              if (it.kind === "agent" || it.kind === "note")
                return (
                  <li key={it.id} className={s.agentRow}>
                    <span className={s.avatar}><OwlStatus size={34} /></span>
                    <div className={s.agentCol}>
                      <p className={`${s.agentBubble} ${it.kind === "note" ? s.bubbleNote : ""}`} data-testid={it.kind === "note" ? "agent-note" : "agent-msg"}>{it.text}</p>
                      {it.cta === "key" && !key && (
                        <div className={s.actions}>
                          <Button onClick={onMakeKey} data-testid="cta-create-key">Create my key</Button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              const card = renderCard(it.kind);
              return card ? (
                <li key={it.id} className={s.agentRow}>
                  <span className={s.avatar} aria-hidden="true"><OwlStatus size={34} state={it.kind === "draft" && busy === "parse" ? "waiting" : "idle"} /></span>
                  <div className={s.cardWrap}>{card}</div>
                </li>
              ) : null;
            })}
            {busy && (
              <li className={s.agentRow} aria-hidden="true">
                <span className={s.avatar}><OwlStatus size={34} state="waiting" /></span>
                <p className={s.agentBubble}>Thinking…</p>
              </li>
            )}
          </ol>

          <div className={s.composerWrap}>
            <button type="button" className={s.quickToggle} aria-expanded={showQuick} onClick={() => setShowQuick((v) => !v)}>
              {showQuick ? "Hide questions" : "Have a question?"}
            </button>
            {showQuick && (
              <div className={s.quick} role="group" aria-label="Quick questions">
                {QUICK_REPLIES.map((q) => (
                  <button key={q.id} type="button" className={s.quickBtn} data-testid="quick-reply" onClick={() => quick(q.id)}>{q.label}</button>
                ))}
              </div>
            )}
            <form className={s.composer} onSubmit={(e) => { e.preventDefault(); void send(text); }}>
              <input aria-label="Message to the agent" className={s.composerInput} value={text} maxLength={500}
                onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoComplete="off" />
              <button type="submit" className={s.send} aria-label="Send" disabled={!text.trim() || !!busy}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" /></svg>
              </button>
            </form>
            <p className={s.composerNote}>The agent answers and drafts. It can’t sign, pay, or decide disputes.</p>
          </div>
          <div ref={endRef} />
        </section>

      </main>
    </div>
  );
}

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
