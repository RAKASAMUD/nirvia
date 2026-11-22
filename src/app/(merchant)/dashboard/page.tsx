"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createPublicClient, http, keccak256, stringToHex, toHex, hexToBytes, type Hex } from "viem";
import { generateBuyerKey, signPayload, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, MERCHANT } from "@/lib/pq/keystore";
import { buildCart, encodeCart, encodeShipClaim, attributesHashOf } from "@/lib/mandate/encode";
import { sendViaWallet } from "@/lib/chain/wallet";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { approveCeiling } from "@/lib/mandate/approve";
import { txOutcome, fmtFusd, fmtFusdNumber, type TxState } from "@/lib/chain/txstatus";
import { encodeCartLink, parseFusdInput, shortHex } from "@/lib/format";
import { groupMerchantOrders, readMerchantOrders, type MerchantOrder } from "@/lib/chain/merchant-orders";
import { escrowAbi as orderReadAbi } from "@/lib/chain/order-abi";
import { GUEST_KEY, useMerchantGate, type Reg } from "@/lib/auth-gate-hook";
import type { CartRequest } from "@/lib/cart-requests/store";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { AppHeader, WalletPill } from "@/components/ui/AppHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TechnicalDetails } from "@/components/ui/TechnicalDetails";
import { TxLoader } from "@/components/TxLoader";
import s from "./dashboard.module.css";

const REGISTRY = process.env.NEXT_PUBLIC_REGISTRY as Hex | undefined;
const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const DEFAULT_BOND = "100"; // fUSD, sama dengan minBond di kontrak (D1)
const REQUEST_POLL_MS = 5000;

// Navigasi sidebar. Saat suspended hanya "Store & bond" yang bisa dibuka.
const NAV = [
  { key: "orders", label: "Orders" },
  { key: "requests", label: "Cart requests" },
  { key: "cart", label: "Sign a cart" },
  { key: "store", label: "Store & bond" },
] as const;
type Section = (typeof NAV)[number]["key"];

const registryAbi = [
  { type: "function", name: "minBond", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "isActive", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "bondOf", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "pubkeyOf", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "bytes" }], stateMutability: "view" },
  {
    type: "function", name: "registerMerchant", stateMutability: "nonpayable",
    inputs: [{ name: "handle", type: "bytes32" }, { name: "kemKeyRef", type: "bytes32" }, { name: "bond", type: "uint256" }], outputs: [],
  },
] as const;

const escrowAbi = [
  {
    type: "function", name: "submitShipClaim", stateMutability: "nonpayable",
    inputs: [{ name: "orderId", type: "uint256" }, { name: "shipMsg", type: "bytes" }, { name: "shipSig", type: "bytes" }], outputs: [],
  },
] as const;

const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

type CartShare = { cartMsg: Hex; cartSig: Hex; merchantPk: Hex; cartHash: Hex };
type Tx = { label: string; hash: Hex; state: TxState; reason?: string };
type Signed = { id: string; title: string; total: string; link: string };

function cartLink(cartMsg: Hex, cartSig: Hex, merchantPk: Hex): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/mandate?cart=${encodeCartLink({ cartMsg, cartSig, merchantPk })}`;
}

export default function MerchantDashboard() {
  const g = useMerchantGate();
  const { view, account, guest, readOnly, reg: current } = g;
  const target = g.address;
  const msg = g.error;
  const onConnect = g.connect;
  const router = useRouter();

  // Tanpa sesi (tanpa wallet dan bukan tamu) dashboard tidak punya isi: arahkan ke /login setelah cek izin wallet selesai.
  useEffect(() => {
    if (g.ready && !account && !guest) router.replace("/login");
  }, [g.ready, account, guest, router]);

  return (
    <>
      <AppHeader
        wallet={<WalletPill>{account && ADDR.test(account) ? shortHex(account) : guest ? "Guest view" : "Not connected"}</WalletPill>}
      />

      <main className={`app-canvas ${s.page}`}>
        {readOnly && view !== "locked" && (
          <section className={s.guestBar} aria-label="Guest view" data-testid="guest-banner">
            <p className={s.guestText}>
              <strong>Guest view - read only.</strong> Showing the demo merchant from chain. Connect a wallet to act.
            </p>
            <Button variant="secondary" onClick={onConnect}>Connect wallet</Button>
          </section>
        )}
        {view === "locked" && (
          <section className={s.card} aria-labelledby="lock-h" data-testid="locked">
            <h1 id="lock-h" className={s.h1}>Merchant dashboard</h1>
            <p className={s.notice}>Connect the wallet of your registered store to see its orders and sign carts.</p>
            {account && !g.chainOk && (
              <p className={s.noticeWarn}>Switch your wallet to QoreChain testnet (chain ID 9800).</p>
            )}
            <div className={s.actions}>
              <Button onClick={onConnect} arrow>Connect wallet</Button>
              <Button variant="ghost" onClick={g.continueAsGuest}>Continue as guest</Button>
            </div>
            {msg && <p role="status" className={s.noticeError}>{msg}</p>}
          </section>
        )}

        {view === "loading" && <p role="status" className={s.notice}>Reading the registry for this wallet…</p>}

        {view === "error" && (
          <section className={s.card} aria-labelledby="err-h" data-testid="registry-error">
            <h2 id="err-h" className={s.h2}>Registry not read</h2>
            <p className={s.notice}>The registry could not be read for this wallet. The dashboard stays closed until it can.</p>
            <div className={s.actions}>
              <Button variant="secondary" onClick={g.retry}>Try again</Button>
            </div>
          </section>
        )}

        {(view === "register" || view === "suspended" || view === "open") && target && typeof current !== "string" && (
          <MerchantConsole key={target} account={target} reg={current} view={view} readOnly={readOnly} />
        )}
      </main>
    </>
  );
}

// Isi dashboard untuk satu alamat. Dibuat ulang (key = alamat) setiap akun berganti, jadi state lama tidak terbawa.
function MerchantConsole({ account, reg, view, readOnly }: { account: Hex; reg: Reg; view: "register" | "suspended" | "open"; readOnly: boolean }) {
  const router = useRouter();
  const merchant = account;
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [name, setName] = useState("");
  const [bond, setBond] = useState(DEFAULT_BOND);
  const [intentHash, setIntentHash] = useState("");
  const [attrs, setAttrs] = useState("size=M");
  const [total, setTotal] = useState("2");
  const [qty, setQty] = useState(1);
  const [shipBy, setShipBy] = useState("1795000000"); // konstanta: hindari hydration mismatch
  const [share, setShare] = useState<CartShare | null>(null);
  const [orderId, setOrderId] = useState("");
  const [courier, setCourier] = useState("");
  const [waybill, setWaybill] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [section, setSection] = useState<Section>(view === "open" ? "requests" : "store");
  // Bagian sekunder dibuka lewat <details>. Sidebar membuka dan menuju bagian yang dipilih.
  const [open, setOpen] = useState<Record<string, boolean>>({ tx: true, signed: false, how: false, cart: false, ship: false });
  // Baca `open` dulu: currentTarget React sudah null saat updater dijalankan.
  const toggle = (k: string) => (e: { currentTarget: HTMLDetailsElement }) => {
    const isOpen = e.currentTarget.open;
    setOpen((o) => (o[k] === isOpen ? o : { ...o, [k]: isOpen }));
  };
  function goTo(key: Section) {
    setSection(key);
    if (key === "cart") setOpen((o) => ({ ...o, cart: true }));
    const id = { requests: "dash-requests", orders: "dash-orders", cart: "dash-cart", store: "dash-store" }[key];
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }
  const [orders, setOrders] = useState<{ list: MerchantOrder[]; now: bigint } | null>(null);
  const [requests, setRequests] = useState<CartRequest[] | null>(null);
  const [nowSec, setNowSec] = useState(0);
  const [signing, setSigning] = useState<string | null>(null);
  const [signed, setSigned] = useState<Signed[]>([]);

  const navOn = view === "open" || view === "suspended";

  // Kunci yang sudah tersimpan di browser dimuat otomatis. Tanpa kunci, tanda tangan keranjang tidak bisa dibuat.
  useEffect(() => {
    if (readOnly) return;
    let alive = true;
    loadKey(MERCHANT)
      .then((k) => alive && k && setKey(k))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [readOnly]);

  const loadOrders = useCallback(async () => {
    setMsg(null);
    if (!ESCROW) return setMsg("Escrow address is not configured.");
    try {
      const list = await readMerchantOrders(client, ESCROW, merchant);
      setOrders({ list, now: BigInt(Math.floor(Date.now() / 1000)) });
    } catch (e) {
      setMsg(`Orders not read from chain: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`);
    }
  }, [merchant]);

  // Antrean permintaan keranjang dari buyer. Hanya membaca data publik. Gagal baca = null (coba lagi berikutnya).
  const fetchRequests = useCallback(
    () =>
      fetch(`/api/cart-requests?merchant=${merchant}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => (b && Array.isArray(b.requests) ? (b.requests as CartRequest[]) : null))
        .catch(() => null),
    [merchant],
  );
  const applyRequests = useCallback((list: CartRequest[] | null) => {
    if (!list) return;
    setRequests(list);
    setNowSec(Math.floor(Date.now() / 1000));
  }, []);

  useEffect(() => {
    if (view !== "open") return;
    let alive = true;
    const pull = () => void fetchRequests().then((l) => alive && applyRequests(l));
    pull();
    const t = setInterval(pull, REQUEST_POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [view, fetchRequests, applyRequests]);

  // Catat tx dari wallet, lalu perbarui statusnya dari receipt. Tidak ada status ok tanpa receipt sukses.
  function track(label: string, hash: Hex) {
    setTxs((t) => [{ label, hash, state: "pending" }, ...t]);
    void txOutcome(client, hash).then((o) =>
      setTxs((t) => t.map((x) => (x.hash === hash ? { ...x, state: o.state, reason: o.reason } : x))),
    );
  }

  async function onKey() {
    setMsg(null);
    if (readOnly) return;
    try {
      const k = (await loadKey(MERCHANT)) ?? generateBuyerKey();
      if (!(await loadKey(MERCHANT))) await saveKey(k, MERCHANT);
      setKey(k);
    } catch {
      setMsg("Key storage in this browser is unavailable.");
    }
  }

  async function onRegister() {
    setMsg(null);
    if (readOnly) return;
    const amount = parseFusdInput(bond);
    if (amount === null) return setMsg("Bond must be a fUSD number with at most 6 decimals. Example: 100 or 100.5.");
    if (!key || !REGISTRY || !FUSD) return setMsg("The key and configuration must be complete.");
    try {
      const handle = keccak256(stringToHex(name));
      const kemKeyRef = keccak256(toHex(key.publicKey));
      await approveCeiling({ token: FUSD, spender: REGISTRY, amount, buyer: merchant });
      const tx = await sendViaWallet({
        account: merchant, address: REGISTRY, abi: registryAbi, functionName: "registerMerchant",
        args: [handle, kemKeyRef, amount],
      });
      track("Register merchant", tx);
    } catch {
      setMsg("Registration failed or was rejected in the wallet.");
    }
  }

  // Tanda tangan manual (cadangan): keranjang dari isi form, bukan dari permintaan buyer.
  function onSignCart() {
    setMsg(null);
    if (readOnly) return;
    if (!key || !ESCROW) return setMsg("The key and escrow must be set.");
    if (!/^0x[0-9a-fA-F]{64}$/.test(intentHash)) return setMsg("Enter the intentHash (keccak256 of the mandate) from the buyer.");
    const totalUnits = parseFusdInput(total);
    if (totalUnits === null || totalUnits === 0n) return setMsg("Total must be a fUSD number greater than zero. Example: 2 or 2.5.");
    const attributes = Object.fromEntries(attrs.split(",").map((kv) => kv.split("=").map((x) => x.trim())) as [string, string][]);
    const cart = buildCart({
      escrow: ESCROW, merchant, intentHash: intentHash as Hex,
      total: totalUnits.toString(), unitPrice: totalUnits.toString(), qty,
      attributesHash: attributesHashOf(attributes), shipBy: Number(shipBy),
      cartNonce: keccak256(toHex(crypto.getRandomValues(new Uint8Array(32)))),
    });
    const cartMsg = encodeCart(cart);
    const cartSig = signPayload(key.secretKey, hexToBytes(cartMsg));
    setShare({ cartMsg, cartSig: toHex(cartSig), merchantPk: toHex(key.publicKey), cartHash: keccak256(cartMsg) });
  }

  // Tanda tangan untuk satu permintaan buyer. Isi keranjang diambil dari permintaan, lalu server dan buyer memeriksanya ulang.
  async function signRequest(r: CartRequest) {
    setMsg(null);
    if (readOnly) return;
    if (!key || !ESCROW) return setMsg("Load the merchant key first (Store & bond).");
    setSigning(r.id);
    try {
      const cart = buildCart({
        escrow: ESCROW, merchant, intentHash: r.intentHash as Hex,
        total: r.total, unitPrice: r.unitPrice, qty: r.qty,
        attributesHash: attributesHashOf(r.attributes), shipBy: r.shipBy,
        cartNonce: keccak256(toHex(crypto.getRandomValues(new Uint8Array(32)))),
      });
      const cartMsg = encodeCart(cart);
      const cartSig = toHex(signPayload(key.secretKey, hexToBytes(cartMsg)));
      const merchantPk = toHex(key.publicKey);
      const res = await fetch("/api/cart-requests/fulfil", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: r.id, cartMsg, cartSig, merchantPk }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setMsg(body.error === "CART_MISMATCH" ? "The cart did not match the request, so nothing was sent." : `The cart was not sent (${body.error ?? res.status}).`);
        return;
      }
      setRequests((l) => (l ?? []).filter((x) => x.id !== r.id));
      setSigned((l) => [{ id: r.id, title: r.title ?? r.sku, total: r.total, link: cartLink(cartMsg, cartSig, merchantPk) }, ...l]);
      setOpen((o) => ({ ...o, signed: true })); // konfirmasi langsung terlihat
    } catch {
      setMsg("Could not reach the server. The request is still waiting.");
    } finally {
      setSigning(null);
    }
  }

  async function onShipClaim() {
    setMsg(null);
    if (readOnly) return;
    if (!key || !ESCROW) return setMsg("Load the merchant key first (Store & bond).");
    if (!/^\d+$/.test(orderId)) return setMsg("Pick an order to ship.");
    // cartHash diambil dari escrow untuk order ini, bukan dari keranjang yang kebetulan ditandatangani di sesi ini.
    let cartHash: Hex;
    try {
      cartHash = (await client.readContract({ address: ESCROW, abi: orderReadAbi, functionName: "orderOf", args: [BigInt(orderId)] })).cartHash;
    } catch {
      return setMsg("Order not read from chain.");
    }
    const claim = { orderId: BigInt(orderId), cartHash, courier, waybill, shippedAt: BigInt(Math.floor(Date.now() / 1000)) };
    const shipMsg = encodeShipClaim(claim);
    const shipSig = signPayload(key.secretKey, hexToBytes(shipMsg));
    try {
      const tx = await sendViaWallet({
        account: merchant, address: ESCROW, abi: escrowAbi, functionName: "submitShipClaim",
        args: [claim.orderId, shipMsg, toHex(shipSig)],
      });
      track("Ship claim", tx);
    } catch {
      setMsg("Ship claim failed or was rejected in the wallet.");
    }
  }

  // Log out: hapus sesi tamu lalu kembali ke /login. Sesi wallet di ekstensi tidak bisa diputus dari aplikasi.
  function onLogout() {
    try {
      sessionStorage.removeItem(GUEST_KEY);
    } catch {
      /* abaikan */
    }
    router.replace("/login");
  }

  const manualLink = share ? cartLink(share.cartMsg, share.cartSig, share.merchantPk) : "";
  const title = view === "register" ? "Register your store" : name || "Your store";
  const pending = requests?.length ?? 0;

  return (
    <>
      {readOnly && <p className={s.notice} data-testid="readonly-note">Connect a wallet to act. Write actions are disabled in guest view.</p>}

      <div className={`${s.shell} ${navOn ? "" : s.shellWide}`}>
        {navOn && (
          <aside className={s.side} aria-label="Merchant account">
            <p className={s.eyebrow}>MERCHANT</p>
            <p className={s.storeName}>{title}</p>
            <nav className={s.nav} aria-label="Merchant sections">
              {NAV.map((t) => {
                const locked = view === "suspended" && t.key !== "store";
                const on = section === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    className={`${s.navItem} ${on ? s.navOn : ""}`}
                    aria-current={on ? "true" : undefined}
                    disabled={locked}
                    title={locked ? "Locked while the store is suspended" : undefined}
                    onClick={() => goTo(t.key)}
                  >
                    <span>{t.label}{locked ? " (locked)" : ""}</span>
                    {t.key === "requests" && pending > 0 && <span className={s.badge} aria-label={`${pending} waiting`}>{pending}</span>}
                  </button>
                );
              })}
            </nav>
            <div className={s.sideFoot}>
              <span className={s.profile}>
                <span className={s.avatar} aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>
                </span>
                Merchant
              </span>
              <button type="button" className={s.logout} onClick={onLogout}>Log out</button>
            </div>
          </aside>
        )}

        <div className={s.content}>
          <section className={s.top} aria-label="Merchant summary">
            <div className={s.identity}>
              {!navOn && <p className={s.eyebrow}>Merchant</p>}
              <h1 className={s.h1}>{title}</h1>
              <div className={s.chips}>
                {view === "open" && <Chip tone="ok">Registered · {reg.possession ? "PQ key proven" : "PQ key not proven"}</Chip>}
                {view === "suspended" && <Chip tone="warn">Suspended</Chip>}
                {view === "register" && <Chip tone="warn">Not registered</Chip>}
              </div>
            </div>
            {reg.registered && (
              <div className={s.bondCard} data-testid="reg-status">
                <p className={s.bondLabel}>Your bond</p>
                <p className={s.bondNum}>
                  <span>{fmtFusdNumber(reg.bond)}</span>
                  <span className={s.unit}>fUSD</span>
                </p>
                <p className={s.bondCaption}>Covers fines if you lose a dispute</p>
              </div>
            )}
          </section>

          {view === "suspended" && (
            <section className={s.card} aria-labelledby="susp-h" data-testid="suspended">
              <h2 id="susp-h" className={s.h2}>Store suspended</h2>
              <dl className={s.fields}>
                <dt>Bond now</dt><dd className={s.mono}>{fmtFusd(reg.bond)}</dd>
                <dt>Minimum bond</dt><dd className={s.mono}>{fmtFusd(reg.minBond)}</dd>
              </dl>
              <p className={s.noticeWarn}>
                Reason: the bond fell below the minimum after a dispute fine. The registry keeps this suspension, a bond top-up
                does not lift it, and no reinstatement path exists yet. Orders and cart signing are locked.
              </p>
            </section>
          )}

          {view === "register" && (
            <StoreSection
              view="register"
              keyLoaded={!!key}
              onKey={onKey}
              name={name}
              setName={setName}
              bond={bond}
              setBond={setBond}
              onRegister={onRegister}
              reg={reg}
              readOnly={readOnly}
            />
          )}

          {navOn && (
            <div className={s.dash}>
              <section id="dash-requests" className={s.card} aria-labelledby="h-req" aria-label="Cart requests" data-testid="cart-requests">
                <div className={s.colHead}>
                  <div className={s.stack}>
                    <h2 id="h-req" className={s.h2}>Cart requests</h2>
                    <p className={s.kicker}>WAITING FOR YOUR SIGNATURE · {pending}</p>
                  </div>
                  <button type="button" className={s.refresh} aria-label="Refresh requests" onClick={() => void fetchRequests().then(applyRequests)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-15 6.7L3 16" /><path d="M3 21v-5h5" /></svg>
                  </button>
                </div>
                <div className={s.scroll}>
                  {requests === null && <p role="status" className={s.notice}>Loading requests…</p>}
                  {requests?.length === 0 && (
                    <p className={s.notice}>No requests right now. A buyer&apos;s request shows up here within a few seconds.</p>
                  )}
                  {requests?.map((r) => (
                    <RequestCard
                      key={r.id}
                      r={r}
                      nowSec={nowSec}
                      busy={signing === r.id}
                      disabled={readOnly || !!signing || !key}
                      onSign={() => void signRequest(r)}
                    />
                  ))}
                </div>
                {!key && !readOnly && requests && requests.length > 0 && (
                  <p className={s.noticeWarn}>Create or load the ML-DSA key in Store &amp; bond before you sign.</p>
                )}
                <details className={s.fold} open={open.signed} onToggle={toggle("signed")}>
                  <summary>Signed carts ({signed.length})</summary>
                  {signed.length === 0 && <p className={s.notice}>Nothing signed in this session yet.</p>}
                  {signed.map((x) => (
                    <div key={x.id} className={s.signedRow}>
                      <div>
                        <p className={s.rowTitle}>{x.title} · {fmtFusd(BigInt(x.total))}</p>
                        <p className={s.reqMeta}>request <span className={s.mono}>{x.id.slice(0, 8)}</span></p>
                      </div>
                      <span className={s.sentNote}>Cart sent to buyer</span>
                      <TechnicalDetails>
                        <label className={s.label} htmlFor={`link-${x.id}`}>Cart link (backup)</label>
                        <input id={`link-${x.id}`} readOnly aria-label="Cart link" className={`${s.field} ${s.mono}`} value={x.link} onFocus={(e) => e.currentTarget.select()} />
                      </TechnicalDetails>
                    </div>
                  ))}
                </details>
                <details className={s.fold} open={open.how} onToggle={toggle("how")}>
                  <summary>How requests work</summary>
                  <p className={s.reqMeta}>
                    A buyer asks for a cart from their chat. You see it here, check it, and sign. Only public data is shared: item, quantity, price, and the mandate hash. To send a cart by hand, use Sign a cart.
                  </p>
                </details>
              </section>

              <section id="dash-orders" className={s.card} aria-labelledby="h-ord" data-testid="order-groups">
                <h2 id="h-ord" className={s.h2}>Your orders</h2>
                <div className={s.actions}>
                  <Button variant="secondary" onClick={loadOrders}>{orders ? "Refresh orders" : "Load my orders"}</Button>
                </div>
                <div className={s.scroll}>
                  {orders && <OrderGroups list={orders.list} now={orders.now} orderId={orderId} onPick={setOrderId} />}
                </div>
                <details className={s.fold} open={open.ship} onToggle={toggle("ship")}>
                  <summary>Ship claim</summary>
                  <p className={s.notice}>
                    Pick an order under Ship now, or enter the order ID. Then add the courier and tracking number.
                  </p>
                  <label className={s.label} htmlFor="oid">Order ID</label>
                  <input id="oid" aria-label="Order ID" className={`${s.field} ${s.mono}`} value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder="Order ID" />
                  <label className={s.label} htmlFor="courier">Courier</label>
                  <input id="courier" aria-label="Courier" className={s.field} value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Courier (e.g. JNE)" />
                  <label className={s.label} htmlFor="waybill">Tracking number</label>
                  <input id="waybill" aria-label="Tracking number" className={`${s.field} ${s.mono}`} value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="Tracking number" />
                  <div className={s.actions}>
                    <Button onClick={onShipClaim} arrow disabled={readOnly}>Submit ship claim</Button>
                    <ButtonLink href="/order" variant="ghost">View order status</ButtonLink>
                  </div>
                </details>
              </section>

              <div id="dash-store" className={s.col}>
                <StoreSection
                  view="open"
                  keyLoaded={!!key}
                  onKey={onKey}
                  name={name}
                  setName={setName}
                  bond={bond}
                  setBond={setBond}
                  onRegister={onRegister}
                  reg={reg}
                  readOnly={readOnly}
                />
                <details id="dash-cart" className={s.fold} open={open.cart} onToggle={toggle("cart")}>
                  <summary>Sign a cart (manual backup)</summary>
                  <p className={s.notice}>Use this only when a buyer sends you the mandate hash directly.</p>
                  <label className={s.label} htmlFor="ih">intentHash (keccak256 of the mandate, from the buyer)</label>
                  <input id="ih" aria-label="intentHash" className={`${s.field} ${s.mono}`} value={intentHash} onChange={(e) => setIntentHash(e.target.value.trim())} />
                  <label className={s.label} htmlFor="attrs">Attributes (key=value, comma-separated)</label>
                  <input id="attrs" aria-label="Atribut" className={s.field} value={attrs} onChange={(e) => setAttrs(e.target.value)} />
                  <label className={s.label} htmlFor="total">Total (fUSD)</label>
                  <input id="total" aria-label="Total" className={`${s.field} ${s.mono}`} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
                  <label className={s.label} htmlFor="qty">Item quantity</label>
                  <input id="qty" aria-label="Jumlah" type="number" min={1} className={s.field} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
                  <label className={s.label} htmlFor="shipby">Ship by (unix)</label>
                  <input id="shipby" aria-label="Ship by" className={`${s.field} ${s.mono}`} value={shipBy} onChange={(e) => setShipBy(e.target.value)} />
                  <div className={s.actions}>
                    <Button onClick={onSignCart} arrow disabled={readOnly}>Sign cart</Button>
                  </div>
                  {share && (
                    <div data-testid="cart-status" className={s.signedBox}>
                      <p className={s.notice}>Cart signed. Share this link with the buyer.</p>
                      <label className={s.label} htmlFor="link">Cart link</label>
                      <input id="link" readOnly aria-label="Cart link" className={`${s.field} ${s.mono}`} value={manualLink} onFocus={(e) => e.currentTarget.select()} />
                      <div className={s.actions}>
                        <Button variant="ghost" onClick={() => navigator.clipboard?.writeText(manualLink).catch(() => undefined)}>Copy link</Button>
                      </div>
                      <details>
                        <summary className={s.notice} style={{ cursor: "pointer" }}>Technical details: cart JSON</summary>
                        <textarea readOnly aria-label="Cart JSON" className={`${s.field} ${s.mono}`} rows={5}
                          value={JSON.stringify(share, null, 2)} />
                      </details>
                    </div>
                  )}
                </details>
                {txs.length > 0 && (
                  <details id="dash-tx" className={s.fold} open={open.tx} onToggle={toggle("tx")} data-testid="tx-list">
                    <summary>Transaction status</summary>
                    {txs.some((x) => x.state === "pending") && <TxLoader label="Waiting for a transaction to be confirmed…" />}
                    {!txs.some((x) => x.state === "pending") && txs[0] && (
                      <TxLoader
                        key={txs[0].hash}
                        label={txs[0].state === "ok" ? "Latest transaction succeeded." : "Latest transaction failed."}
                        state={txs[0].state === "ok" ? "ok" : "fail"}
                      />
                    )}
                    <ul className={s.txList}>
                      {txs.map((x) => (
                        <li key={x.hash} data-testid="tx-row" className={s.txRow}>
                          <strong>{x.label}</strong>{" "}
                          <span className={`ui-chip ${x.state === "ok" ? "ui-chip-ok" : x.state === "failed" ? "ui-chip-warn" : "ui-chip-neutral"}`}>
                            {x.state === "ok" ? "succeeded" : x.state === "failed" ? "failed" : "pending"}
                          </span>
                          <p className={s.txHash}><HashValue value={x.hash} /></p>
                          {x.reason && <p className={s.notice}>{x.reason}</p>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </div>
          )}

          {msg && <p role="status" className={s.noticeError}>{msg}</p>}
        </div>
      </div>
    </>
  );
}

// Satu kartu permintaan dari buyer. Semua isi berasal dari antrean publik; server dan buyer memeriksa ulang.
function RequestCard({ r, nowSec, busy, disabled, onSign }: { r: CartRequest; nowSec: number; busy: boolean; disabled: boolean; onSign: () => void }) {
  const attrs = Object.entries(r.attributes).map(([k, v]) => `${k}=${v}`).join(", ") || "any";
  const minsAgo = Math.max(0, Math.round((nowSec - Math.floor(r.createdAt / 1000)) / 60));
  return (
    <article className={s.reqCard} data-testid="cart-request">
      <div className={s.reqHead}>
        <div>
          <p className={s.reqTitle}>{r.title ?? r.sku}</p>
          <p className={s.reqMeta}>Requested {minsAgo < 1 ? "just now" : `${minsAgo} min ago`} · request <span className={s.mono}>{r.id.slice(0, 8)}</span></p>
        </div>
        <Chip tone="neutral">Waiting</Chip>
      </div>
      <dl className={s.reqGrid}>
        <dt>Quantity</dt><dd>{r.qty}</dd>
        <dt>Unit price</dt><dd>{fmtFusd(BigInt(r.unitPrice))}</dd>
        <dt>Total</dt><dd>{fmtFusd(BigInt(r.total))}</dd>
        <dt>Attributes</dt><dd>{attrs}</dd>
        <dt>Ship by</dt><dd><LocalTime unix={r.shipBy} /></dd>
        <dt>Mandate hash</dt><dd><HashValue value={r.intentHash} /></dd>
      </dl>
      <p className={s.reqWarn}>
        Check the item, price, and ship-by time before you sign. If you miss the ship-by time, the buyer can get a refund and you are fined 20 fUSD from your bond.
      </p>
      <div className={s.reqActions}>
        <Button onClick={onSign} arrow disabled={disabled}>{busy ? "Signing…" : "Sign cart"}</Button>
        <span className={s.note}>The cart goes back to the buyer&apos;s chat.</span>
      </div>
    </article>
  );
}

// Kelompok order menurut tindakan: Ship now, Needs attention, In progress, Done.
function OrderGroups({ list, now, orderId, onPick }: { list: MerchantOrder[]; now: bigint; orderId: string; onPick: (id: string) => void }) {
  const g = groupMerchantOrders(list, now);
  const row = (x: MerchantOrder) => (
    <span className={s.orderMeta}>
      <strong>Order #{String(x.id)} · {fmtFusd(x.total)}</strong>
      <span>Ship by <LocalTime unix={Number(x.shipBy)} /></span>
    </span>
  );
  return (
    <>
      {list.length === 0 && <p className={s.notice}>No orders for this wallet in the last 50 escrow orders.</p>}
      {g.shipNow.length > 0 && (
        <>
          <h3 className={s.groupTitle}>Ship now</h3>
          <ul className={s.orderList}>
            {g.shipNow.map((x) => (
              <li key={String(x.id)} className={s.orderNow}>
                {row(x)}
                <Button variant="secondary" onClick={() => onPick(String(x.id))} aria-pressed={orderId === String(x.id)}>
                  {orderId === String(x.id) ? "Selected" : "Ship this"}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {g.attention.length > 0 && (
        <>
          <h3 className={s.groupTitle}>Needs attention</h3>
          <ul className={s.orderList}>
            {g.attention.map((x) => (
              <li key={String(x.id)} className={s.orderWarn}>
                <span className={s.orderMeta}>
                  <strong>Order #{String(x.id)} · {fmtFusd(x.total)}</strong>
                  <span className={s.noticeWarn}>
                    {x.reason === "late" ? "Ship-by time passed without a ship claim. The buyer can get a refund and you can be fined." : "The buyer asked for a return. Accept or reject before the return window ends."}
                  </span>
                </span>
                <ButtonLink href={`/order?id=${x.id}`} variant="ghost">Open order</ButtonLink>
              </li>
            ))}
          </ul>
        </>
      )}
      {g.inProgress.length > 0 && (
        <>
          <h3 className={s.groupTitle}>In progress</h3>
          <ul className={s.orderList}>
            {g.inProgress.map((x) => (
              <li key={String(x.id)} className={s.orderQuiet}>
                <span className={s.orderMeta}><strong>Order #{String(x.id)} · {fmtFusd(x.total)}</strong><span>Shipped. Funds release after the dispute window.</span></span>
                <ButtonLink href={`/order?id=${x.id}`} variant="ghost">Open order</ButtonLink>
              </li>
            ))}
          </ul>
        </>
      )}
      {g.done.length > 0 && (
        <details>
          <summary className={s.notice} style={{ cursor: "pointer" }}>Done ({g.done.length})</summary>
          <ul className={s.orderList}>
            {g.done.map((x) => (
              <li key={String(x.id)} className={s.orderQuiet}>
                <span className={s.orderMeta}><strong>Order #{String(x.id)} · {fmtFusd(x.total)}</strong><span>{x.state === 3 ? "Paid to you" : "Refunded to the buyer"}</span></span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

// Bagian Store & bond: buat kunci, dan (hanya saat belum terdaftar) daftar toko dan bond.
function StoreSection(p: {
  view: "register" | "open";
  keyLoaded: boolean;
  onKey: () => void;
  name: string;
  setName: (v: string) => void;
  bond: string;
  setBond: (v: string) => void;
  onRegister: () => void;
  reg: Reg;
  readOnly: boolean;
}) {
  return (
    <div className={s.panel}>
      <section className={s.card} aria-labelledby="s1">
        <h2 id="s1" className={s.h2}>Wallet and key</h2>
        <div className={s.actions}>
          <Button variant="ghost" onClick={p.onKey} disabled={p.readOnly}>Create or load ML-DSA key</Button>
        </div>
        {p.keyLoaded && <p data-testid="merchant-key" className={s.notice}>Merchant key saved in this browser.</p>}
        <p className={s.noticeWarn}>
          MVP warning: the private key is stored in this browser&apos;s IndexedDB. If site data is cleared, the key is lost. The key is never sent to the server.
        </p>
      </section>

      {p.view === "register" && (
        <section className={s.card} aria-labelledby="s2">
          <h2 id="s2" className={s.h2}>Status and registration</h2>
          <dl className={s.fields}>
            <dt>Minimum bond</dt><dd className={s.mono}>{fmtFusd(p.reg.minBond)}</dd>
            <dt>PQC key ownership</dt><dd>{p.reg.possession ? "proven" : "not proven"}</dd>
          </dl>
          {!p.reg.possession && (
            <p className={s.noticeWarn}>
              Register the ML-DSA key on chain first. The contract rejects registration without proven key ownership.
            </p>
          )}
          <label className={s.label} htmlFor="store">Store name</label>
          <input id="store" aria-label="Store name" className={s.field} value={p.name} onChange={(e) => p.setName(e.target.value)} />
          <label className={s.label} htmlFor="bond">Bond (fUSD)</label>
          <input id="bond" aria-label="Bond" className={`${s.field} ${s.mono}`} inputMode="decimal" value={p.bond} onChange={(e) => p.setBond(e.target.value)} />
          <div className={s.actions}>
            <Button onClick={p.onRegister} arrow disabled={p.readOnly}>Register (approve bond, then register)</Button>
          </div>
        </section>
      )}
    </div>
  );
}
