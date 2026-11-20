"use client";

import { useState } from "react";
import { createPublicClient, http, keccak256, stringToHex, toHex, hexToBytes, type Hex } from "viem";
import { generateBuyerKey, signPayload, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, MERCHANT } from "@/lib/pq/keystore";
import { buildCart, encodeCart, encodeShipClaim, attributesHashOf } from "@/lib/mandate/encode";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { approveCeiling } from "@/lib/mandate/approve";
import { txOutcome, fmtFusd, fmtFusdNumber, type TxState } from "@/lib/chain/txstatus";
import { encodeCartLink, parseFusdInput, shortHex } from "@/lib/format";
import { groupMerchantOrders, readMerchantOrders, type MerchantOrder } from "@/lib/chain/merchant-orders";
import { escrowAbi as orderReadAbi } from "@/lib/chain/order-abi";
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

export default function MerchantDashboard() {
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [merchant, setMerchant] = useState("");
  const [status, setStatus] = useState<{ active: boolean; possession: boolean; minBond: bigint; bond: bigint } | null>(null);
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
  const [section, setSection] = useState<Section>("orders");
  const [orders, setOrders] = useState<{ list: MerchantOrder[]; now: bigint } | null>(null);

  async function loadOrders() {
    setMsg(null);
    if (!ESCROW || !ADDR.test(merchant)) return setMsg("Connect or enter the merchant wallet address first (Store & bond).");
    try {
      const list = await readMerchantOrders(client, ESCROW, merchant as Hex);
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
    try {
      const k = (await loadKey(MERCHANT)) ?? generateBuyerKey();
      if (!(await loadKey(MERCHANT))) await saveKey(k, MERCHANT);
      setKey(k);
    } catch {
      setMsg("Key storage in this browser is unavailable.");
    }
  }

  async function onCheck() {
    setMsg(null);
    if (!REGISTRY || !ADDR.test(merchant)) return setMsg("Enter the merchant wallet address and make sure the registry is configured.");
    const addr = merchant as Hex;
    const [active, minBond, pq, bondNow] = await Promise.all([
      client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "isActive", args: [addr] }),
      client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "minBond" }),
      client.readContract({ address: PQC_KEY_STATUS, abi: pqcKeyStatusAbi, functionName: "pqcKeyStatus", args: [addr] }),
      client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "bondOf", args: [addr] }),
    ]);
    // Kontrak tetap yang memutus. Cek ini hanya untuk tampilan.
    setStatus({ active, possession: pq[3], minBond, bond: bondNow });
  }

  async function onRegister() {
    setMsg(null);
    const amount = parseFusdInput(bond);
    if (amount === null) return setMsg("Bond must be a fUSD number with at most 6 decimals. Example: 100 or 100.5.");
    if (!key || !REGISTRY || !FUSD || !ADDR.test(merchant)) return setMsg("The key, wallet, and configuration must be complete.");
    try {
      const handle = keccak256(stringToHex(name));
      const kemKeyRef = keccak256(toHex(key.publicKey));
      await approveCeiling({ token: FUSD, spender: REGISTRY, amount, buyer: merchant as Hex });
      const tx = await sendViaWallet({
        account: merchant as Hex, address: REGISTRY, abi: registryAbi, functionName: "registerMerchant",
        args: [handle, kemKeyRef, amount],
      });
      track("Register merchant", tx);
    } catch {
      setMsg("Registration failed or was rejected in the wallet.");
    }
  }

  function onSignCart() {
    setMsg(null);
    if (!key || !ESCROW || !ADDR.test(merchant)) return setMsg("The key, merchant address, and escrow must be set.");
    if (!/^0x[0-9a-fA-F]{64}$/.test(intentHash)) return setMsg("Enter the intentHash (keccak256 of the mandate) from the buyer.");
    const totalUnits = parseFusdInput(total);
    if (totalUnits === null || totalUnits === 0n) return setMsg("Total must be a fUSD number greater than zero. Example: 2 or 2.5.");
    const attributes = Object.fromEntries(attrs.split(",").map((kv) => kv.split("=").map((s) => s.trim())) as [string, string][]);
    const cart = buildCart({
      escrow: ESCROW, merchant: merchant as Hex, intentHash: intentHash as Hex,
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
    if (!key || !ESCROW || !ADDR.test(merchant)) return setMsg("Load the merchant key and wallet first (Store & bond).");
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
        account: merchant as Hex, address: ESCROW, abi: escrowAbi, functionName: "submitShipClaim",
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

  return (
    <>
      <FloatingHeader
        active="merchant"
        tabs={TABS}
        wallet={<span className={s.walletPill}>{ADDR.test(merchant) ? shortHex(merchant) : "No wallet yet"}</span>}
      />

      <main className={s.page}>
        <section className={s.top} aria-label="Merchant summary">
          <div className={s.identity}>
            <p className={s.eyebrow}>Merchant</p>
            <h1 className={s.h1}>{name || "Your store"}</h1>
            <div className={s.chips}>
              {status ? (
                status.active ? (
                  <Chip tone="ok">Registered · {status.possession ? "PQ key proven" : "PQ key not proven"}</Chip>
                ) : (
                  <Chip tone="warn">Not registered</Chip>
                )
              ) : (
                <Chip tone="neutral">Status not checked</Chip>
              )}
            </div>
          </div>
          {status && status.active && (
            <div className={s.bondCard} data-testid="reg-status">
              <p className={s.bondLabel}>Your bond</p>
              <p className={s.bondNum}>
                <span>{fmtFusdNumber(status.bond)}</span>
                <span className={s.unit}>fUSD</span>
              </p>
              <p className={s.bondCaption}>Covers fines if you lose a dispute</p>
            </div>
          )}
        </section>

        <nav className={s.tabs} aria-label="Merchant sections">
          {SECTIONS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`${s.tab} ${section === t.key ? s.tabOn : ""}`}
              aria-pressed={section === t.key}
              onClick={() => setSection(t.key)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {section === "store" && (
          <div className={s.panel}>
            <section className={s.card} aria-labelledby="s1">
              <h2 id="s1" className={s.h2}>Wallet and key</h2>
              <div className={s.actions}>
                <Button variant="ghost" onClick={async () => setMerchant(await connectWallet().catch(() => ""))}>Connect wallet</Button>
              </div>
              <label className={s.label} htmlFor="merchant-addr">Merchant wallet address</label>
              <input id="merchant-addr" aria-label="Merchant wallet address" className={`${s.field} ${s.mono}`} value={merchant}
                onChange={(e) => setMerchant(e.target.value.trim())} placeholder="0x..." />
              <div className={s.actions}>
                <Button variant="ghost" onClick={onKey}>Create or load ML-DSA key</Button>
              </div>
              {key && <p data-testid="merchant-key" className={s.notice}>Merchant key saved in this browser.</p>}
              <p className={s.noticeWarn}>
                MVP warning: the private key is stored in this browser&apos;s IndexedDB. If site data is cleared, the key is lost. The key is never sent to the server.
              </p>
            </section>

            <section className={s.card} aria-labelledby="s2">
              <h2 id="s2" className={s.h2}>Status and registration</h2>
              <div className={s.actions}>
                <Button variant="ghost" onClick={onCheck}>Check status</Button>
              </div>
              {status && (
                <dl className={s.fields}>
                  <dt>Minimum bond</dt><dd className={s.mono}>{fmtFusd(status.minBond)}</dd>
                  <dt>PQC key ownership</dt><dd>{status.possession ? "proven" : "not proven"}</dd>
                </dl>
              )}
              {status && !status.possession && (
                <p className={s.noticeWarn}>
                  Register the ML-DSA key on chain first. The contract rejects registration without proven key ownership.
                </p>
              )}
              <label className={s.label} htmlFor="store">Store name</label>
              <input id="store" aria-label="Store name" className={s.field} value={name} onChange={(e) => setName(e.target.value)} />
              <label className={s.label} htmlFor="bond">Bond (fUSD)</label>
              <input id="bond" aria-label="Bond" className={`${s.field} ${s.mono}`} inputMode="decimal" value={bond} onChange={(e) => setBond(e.target.value)} />
              <div className={s.actions}>
                <Button onClick={onRegister} arrow>Register (approve bond, then register)</Button>
              </div>
            </section>
          </div>
        )}

        {section === "cart" && (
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
                <Button onClick={onSignCart} arrow>Sign cart</Button>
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

        {section === "orders" && (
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
                <Button onClick={onShipClaim} arrow>Submit ship claim</Button>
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
      </main>
    </>
  );
}
