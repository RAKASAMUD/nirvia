"use client";

import { useEffect, useState } from "react";
import { createPublicClient, http, keccak256, stringToHex, toHex, hexToBytes, type Hex } from "viem";
import { generateBuyerKey, signPayload, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, MERCHANT } from "@/lib/pq/keystore";
import { buildCart, encodeCart, encodeShipClaim, attributesHashOf } from "@/lib/mandate/encode";
import { connectWallet, hasWallet, readAccounts, readChainId, sendViaWallet, subscribeWallet } from "@/lib/chain/wallet";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { approveCeiling } from "@/lib/mandate/approve";
import { txOutcome, fmtFusd, fmtFusdNumber, type TxState } from "@/lib/chain/txstatus";
import { encodeCartLink, parseFusdInput, shortHex } from "@/lib/format";
import { groupMerchantOrders, readMerchantOrders, type MerchantOrder } from "@/lib/chain/merchant-orders";
import { escrowAbi as orderReadAbi } from "@/lib/chain/order-abi";
import { CHAIN_OK, DEMO_MERCHANT, merchantGate, regStatus, type RegStatus, type GateView } from "@/lib/merchant/gate";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { FloatingHeader } from "@/components/ui/FloatingHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TxLoader } from "@/components/TxLoader";
import s from "./dashboard.module.css";

const REGISTRY = process.env.NEXT_PUBLIC_REGISTRY as Hex | undefined;
const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02" as Hex;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const DEFAULT_BOND = "100"; // fUSD, sama dengan minBond di kontrak (D1)

const TABS = [
  { key: "buyer", label: "Buyer", href: "/mandate" },
  { key: "merchant", label: "Merchant", href: "/dashboard" },
  { key: "orders", label: "Orders", href: "/order" },
];

const SECTIONS = [
  { key: "orders", label: "Orders" },
  { key: "cart", label: "Sign a cart" },
  { key: "store", label: "Store & bond" },
] as const;
type Section = (typeof SECTIONS)[number]["key"];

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

const pqcKeyStatusAbi = [
  {
    type: "function", name: "pqcKeyStatus", stateMutability: "view",
    inputs: [{ name: "who", type: "address" }],
    outputs: [{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }],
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
type Reg = RegStatus & { possession: boolean };

// Baca Registry untuk satu alamat. Gagal apa pun = error (gerbang tetap tertutup).
async function readRegistry(addr: Hex): Promise<Reg> {
  if (!REGISTRY) throw new Error("registry not configured");
  const [active, minBond, bond, pubkey, pq] = await Promise.all([
    client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "isActive", args: [addr] }),
    client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "minBond" }),
    client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "bondOf", args: [addr] }),
    client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "pubkeyOf", args: [addr] }),
    // Hanya untuk tampilan (PQ key proven). Precompile mati = dianggap belum terbukti.
    client
      .readContract({ address: PQC_KEY_STATUS, abi: pqcKeyStatusAbi, functionName: "pqcKeyStatus", args: [addr] })
      .catch(() => null),
  ]);
  return { ...regStatus({ active, bond, minBond, pubkey }), possession: pq?.[3] === true };
}

export default function MerchantDashboard() {
  const [account, setAccount] = useState<Hex | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  // Hasil baca Registry disimpan bersama alamatnya, supaya hasil akun lama tidak tampil untuk akun baru.
  const [reg, setReg] = useState<{ account: Hex; value: Reg | "error" } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [guest, setGuest] = useState(false); // mode tamu: hanya di state, tidak disimpan
  const [msg, setMsg] = useState<string | null>(null);

  const chainOk = CHAIN_OK(chainId);
  // Akun yang dibaca: wallet, atau merchant demo di mode tamu.
  const target: Hex | null = account ?? (guest ? DEMO_MERCHANT : null);

  // Auto-reconnect dari izin yang sudah ada (eth_accounts, tanpa popup). Sesi tidak disimpan di localStorage.
  useEffect(() => {
    let alive = true;
    readAccounts().then((a) => alive && setAccount(a)).catch(() => undefined);
    readChainId().then((c) => alive && setChainId(c)).catch(() => undefined);
    const off = subscribeWallet({
      onAccounts: (accs) => setAccount(accs[0] ?? null),
      onChain: (c) => setChainId(c),
    });
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Cek ulang Registry setiap akun atau chain berubah (dan saat Try again).
  useEffect(() => {
    if (!target || (account && !chainOk)) return;
    let alive = true;
    readRegistry(target)
      .then((value) => alive && setReg({ account: target, value }))
      .catch(() => alive && setReg({ account: target, value: "error" }));
    return () => {
      alive = false;
    };
  }, [target, account, chainOk, attempt]);

  const current: Reg | "error" | "loading" =
    reg && target && reg.account.toLowerCase() === target.toLowerCase() ? reg.value : "loading";
  const view: GateView = merchantGate({ account, chainOk, guest, reg: current });
  const readOnly = !account; // hanya mode tamu yang tanpa wallet

  async function onConnect() {
    setMsg(null);
    if (!hasWallet()) return setMsg("No wallet found. Install a browser wallet, then reload this page.");
    try {
      const a = await connectWallet();
      setGuest(false);
      setAccount(a);
    } catch {
      setMsg("Connection was rejected or failed in the wallet.");
    }
  }

  return (
    <>
      <FloatingHeader
        active="merchant"
        tabs={TABS}
        wallet={<span className={s.walletPill}>{account && ADDR.test(account) ? shortHex(account) : guest ? "Guest view" : "Not connected"}</span>}
      />

      <main className={s.page}>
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
            {account && !chainOk && (
              <p className={s.noticeWarn}>Switch your wallet to QoreChain testnet (chain ID 9800).</p>
            )}
            <div className={s.actions}>
              <Button onClick={onConnect} arrow>Connect wallet</Button>
              <Button variant="ghost" onClick={() => setGuest(true)}>Continue as guest</Button>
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
              <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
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
  const [section, setSection] = useState<Section>(view === "open" ? "orders" : "store");
  const [orders, setOrders] = useState<{ list: MerchantOrder[]; now: bigint } | null>(null);

  const tabsOn = view === "open";

  async function loadOrders() {
    setMsg(null);
    if (!ESCROW) return setMsg("Escrow address is not configured.");
    try {
      const list = await readMerchantOrders(client, ESCROW, merchant);
      setOrders({ list, now: BigInt(Math.floor(Date.now() / 1000)) });
    } catch (e) {
      setMsg(`Orders not read from chain: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`);
    }
  }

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

  function onSignCart() {
    setMsg(null);
    if (readOnly) return;
    if (!key || !ESCROW) return setMsg("The key and escrow must be set.");
    if (!/^0x[0-9a-fA-F]{64}$/.test(intentHash)) return setMsg("Enter the intentHash (keccak256 of the mandate) from the buyer.");
    const totalUnits = parseFusdInput(total);
    if (totalUnits === null || totalUnits === 0n) return setMsg("Total must be a fUSD number greater than zero. Example: 2 or 2.5.");
    const attributes = Object.fromEntries(attrs.split(",").map((kv) => kv.split("=").map((s) => s.trim())) as [string, string][]);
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

  const link = share && typeof window !== "undefined"
    ? `${window.location.origin}/mandate?cart=${encodeCartLink({ cartMsg: share.cartMsg, cartSig: share.cartSig, merchantPk: share.merchantPk })}`
    : "";

  const title = view === "register" ? "Register your store" : name || "Your store";

  return (
    <>
      {readOnly && <p className={s.notice} data-testid="readonly-note">Connect a wallet to act. Write actions are disabled in guest view.</p>}

      <section className={s.top} aria-label="Merchant summary">
        <div className={s.identity}>
          <p className={s.eyebrow}>Merchant</p>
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

      {(tabsOn || view === "suspended") && (
        <nav className={s.tabs} aria-label="Merchant sections">
          {SECTIONS.map((t) => {
            const locked = view === "suspended" && t.key !== "store";
            return (
              <button
                key={t.key}
                type="button"
                className={`${s.tab} ${section === t.key ? s.tabOn : ""}`}
                aria-pressed={section === t.key}
                disabled={locked}
                title={locked ? "Locked while the store is suspended" : undefined}
                onClick={() => setSection(t.key)}
              >
                {t.label}{locked ? " (locked)" : ""}
              </button>
            );
          })}
        </nav>
      )}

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
          msg={msg}
          readOnly={readOnly}
        />
      )}

      {tabsOn && section === "store" && (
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
          msg={msg}
          readOnly={readOnly}
        />
      )}

      {tabsOn && section === "cart" && (
        <div className={s.panel}>
          <section className={s.card} aria-labelledby="s3">
            <h2 id="s3" className={s.h2}>Sign a cart</h2>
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
                <input id="link" readOnly aria-label="Cart link" className={`${s.field} ${s.mono}`} value={link} onFocus={(e) => e.currentTarget.select()} />
                <div className={s.actions}>
                  <Button variant="ghost" onClick={() => navigator.clipboard?.writeText(link).catch(() => undefined)}>Copy link</Button>
                </div>
                <details>
                  <summary className={s.notice} style={{ cursor: "pointer" }}>Technical details: cart JSON</summary>
                  <textarea readOnly aria-label="Cart JSON" className={`${s.field} ${s.mono}`} rows={5}
                    value={JSON.stringify(share, null, 2)} />
                </details>
              </div>
            )}
          </section>
        </div>
      )}

      {tabsOn && section === "orders" && (
        <div className={s.panel}>
          <section className={s.card} aria-labelledby="s5" data-testid="order-groups">
            <h2 id="s5" className={s.h2}>Your orders</h2>
            <div className={s.actions}>
              <Button variant="secondary" onClick={loadOrders}>{orders ? "Refresh orders" : "Load my orders"}</Button>
            </div>
            {orders && (() => {
              const g = groupMerchantOrders(orders.list, orders.now);
              const row = (x: MerchantOrder) => (
                <span className={s.orderMeta}>
                  <strong>Order #{String(x.id)} · {fmtFusd(x.total)}</strong>
                  <span>Ship by <LocalTime unix={Number(x.shipBy)} /></span>
                </span>
              );
              return (
                <>
                  {orders.list.length === 0 && <p className={s.notice}>No orders for this wallet in the last 50 escrow orders.</p>}
                  {g.shipNow.length > 0 && (
                    <>
                      <h3 className={s.groupTitle}>Ship now</h3>
                      <ul className={s.orderList}>
                        {g.shipNow.map((x) => (
                          <li key={String(x.id)} className={s.orderNow}>
                            {row(x)}
                            <Button variant="secondary" onClick={() => setOrderId(String(x.id))} aria-pressed={orderId === String(x.id)}>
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
            })()}
          </section>

          <section className={s.card} aria-labelledby="s4">
            <h2 id="s4" className={s.h2}>Ship claim</h2>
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
          </section>
        </div>
      )}

      {txs.length > 0 && (
        <section className={s.card} aria-labelledby="txs" data-testid="tx-list">
          <h2 id="txs" className={s.h2}>Transaction status</h2>
          {txs.some((t) => t.state === "pending") && <TxLoader label="Waiting for a transaction to be confirmed…" />}
          <ul className={s.txList}>
            {txs.map((t) => (
              <li key={t.hash} data-testid="tx-row" className={s.txRow}>
                <strong>{t.label}</strong>{" "}
                <span className={`ui-chip ${t.state === "ok" ? "ui-chip-ok" : t.state === "failed" ? "ui-chip-warn" : "ui-chip-neutral"}`}>
                  {t.state === "ok" ? "succeeded" : t.state === "failed" ? "failed" : "pending"}
                </span>
                <p className={s.txHash}><HashValue value={t.hash} /></p>
                {t.reason && <p className={s.notice}>{t.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {msg && <p role="status" className={s.noticeError}>{msg}</p>}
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
  msg: string | null;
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
