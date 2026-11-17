"use client";

import { useState } from "react";
import Link from "next/link";
import { createPublicClient, http, keccak256, stringToHex, toHex, hexToBytes, type Hex } from "viem";
import { generateBuyerKey, signPayload, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, MERCHANT } from "@/lib/pq/keystore";
import { buildCart, encodeCart, encodeShipClaim, attributesHashOf } from "@/lib/mandate/encode";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { approveCeiling } from "@/lib/mandate/approve";
import { txOutcome, fmtFusd, type TxState } from "@/lib/chain/txstatus";
import { encodeCartLink, parseFusdInput } from "@/lib/format";
import { HashValue } from "@/components/HashValue";

const REGISTRY = process.env.NEXT_PUBLIC_REGISTRY as Hex | undefined;
const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02" as Hex;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const DEFAULT_BOND = "100"; // fUSD, sama dengan minBond di kontrak (D1)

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
      setMsg("Penyimpanan kunci di browser ini tidak tersedia.");
    }
  }

  async function onCheck() {
    setMsg(null);
    if (!REGISTRY || !ADDR.test(merchant)) return setMsg("Isi alamat wallet merchant dan pastikan registry sudah dikonfigurasi.");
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
    if (amount === null) return setMsg("Bond harus angka fUSD, paling banyak 6 desimal. Contoh: 100 atau 100,5.");
    if (!key || !REGISTRY || !FUSD || !ADDR.test(merchant)) return setMsg("Kunci, wallet, dan konfigurasi harus lengkap.");
    try {
      const handle = keccak256(stringToHex(name));
      const kemKeyRef = keccak256(toHex(key.publicKey));
      await approveCeiling({ token: FUSD, spender: REGISTRY, amount, buyer: merchant as Hex });
      const tx = await sendViaWallet({
        account: merchant as Hex, address: REGISTRY, abi: registryAbi, functionName: "registerMerchant",
        args: [handle, kemKeyRef, amount],
      });
      track("Daftar merchant", tx);
    } catch {
      setMsg("Pendaftaran gagal atau ditolak di wallet.");
    }
  }

  function onSignCart() {
    setMsg(null);
    if (!key || !ESCROW || !ADDR.test(merchant)) return setMsg("Kunci, alamat merchant, dan escrow harus ada.");
    if (!/^0x[0-9a-fA-F]{64}$/.test(intentHash)) return setMsg("Isi intentHash (keccak256 mandat) dari pembeli.");
    const totalUnits = parseFusdInput(total);
    if (totalUnits === null || totalUnits === 0n) return setMsg("Total harus angka fUSD lebih dari nol. Contoh: 2 atau 2,5.");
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
    if (!key || !share || !ESCROW) return setMsg("Tanda tangani keranjang dulu.");
    const claim = { orderId: BigInt(orderId), cartHash: share.cartHash, courier, waybill, shippedAt: BigInt(Math.floor(Date.now() / 1000)) };
    const shipMsg = encodeShipClaim(claim);
    const shipSig = signPayload(key.secretKey, hexToBytes(shipMsg));
    try {
      const tx = await sendViaWallet({
        account: merchant as Hex, address: ESCROW, abi: escrowAbi, functionName: "submitShipClaim",
        args: [claim.orderId, shipMsg, toHex(shipSig)],
      });
      track("Klaim kirim", tx);
    } catch {
      setMsg("Klaim kirim gagal atau ditolak di wallet.");
    }
  }

  const link = share && typeof window !== "undefined"
    ? `${window.location.origin}/mandate?cart=${encodeCartLink({ cartMsg: share.cartMsg, cartSig: share.cartSig, merchantPk: share.merchantPk })}`
    : "";

  return (
    <main className="page">
      <p className="eyebrow">Dasbor merchant</p>
      <h1 className="title">Daftar, tanda tangani keranjang, catat kirim</h1>
      <p className="lede">Langkah ini dikerjakan berurutan. Setiap tanda tangan dibuat di browser ini. Jumlah ditulis dalam fUSD.</p>

      <section className="card" aria-labelledby="s1">
        <h2 id="s1">1. Wallet dan kunci</h2>
        <div className="actions">
          <button className="btn" onClick={async () => setMerchant(await connectWallet().catch(() => ""))}>Hubungkan wallet</button>
        </div>
        <label className="label" htmlFor="merchant-addr">Alamat wallet merchant</label>
        <input id="merchant-addr" aria-label="Alamat wallet merchant" className="input mono" value={merchant}
          onChange={(e) => setMerchant(e.target.value.trim())} placeholder="0x..." />
        <div className="actions">
          <button className="btn" onClick={onKey}>Buat atau muat kunci ML-DSA</button>
        </div>
        {key && <p data-testid="merchant-key" className="notice">Kunci merchant tersimpan di browser ini.</p>}
        <p className="notice notice-warn">
          Peringatan MVP: kunci privat disimpan di IndexedDB browser ini. Kalau data situs dihapus, kunci hilang. Kunci tidak pernah dikirim ke server.
        </p>
      </section>

      <section className="card" aria-labelledby="s2">
        <h2 id="s2">2. Status dan pendaftaran</h2>
        <div className="actions">
          <button className="btn" onClick={onCheck}>Cek status</button>
        </div>
        {status && (
          <div data-testid="reg-status" className="card" style={{ padding: 12 }}>
            {status.active ? (
              <span className="chip chip-ok" data-testid="reg-badge">Terdaftar · bond {fmtFusd(status.bond)}</span>
            ) : (
              <span className="chip chip-pending" data-testid="reg-badge">Belum terdaftar</span>
            )}
            <dl className="fields" style={{ marginTop: 10 }}>
              <dt>Bond minimum</dt><dd className="mono">{fmtFusd(status.minBond)}</dd>
              <dt>Kepemilikan kunci PQC</dt><dd>{status.possession ? "terbukti" : "belum terbukti"}</dd>
            </dl>
            {!status.possession && (
              <p className="notice notice-warn">
                Daftarkan kunci ML-DSA ke chain dulu. Kontrak menolak pendaftaran tanpa kepemilikan terbukti.
              </p>
            )}
          </div>
        )}
        <label className="label" htmlFor="store">Nama toko</label>
        <input id="store" aria-label="Nama toko" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="label" htmlFor="bond">Bond (fUSD)</label>
        <input id="bond" aria-label="Bond" className="input mono" inputMode="decimal" value={bond} onChange={(e) => setBond(e.target.value)} />
        <div className="actions">
          <button className="btn btn-primary" onClick={onRegister}>Daftar (setujui bond, lalu daftar)</button>
        </div>
      </section>

      <section className="card" aria-labelledby="s3">
        <h2 id="s3">3. Keranjang</h2>
        <label className="label" htmlFor="ih">intentHash (keccak256 mandat, dari pembeli)</label>
        <input id="ih" aria-label="intentHash" className="input mono" value={intentHash} onChange={(e) => setIntentHash(e.target.value.trim())} />
        <label className="label" htmlFor="attrs">Atribut (kunci=nilai, pisah koma)</label>
        <input id="attrs" aria-label="Atribut" className="input" value={attrs} onChange={(e) => setAttrs(e.target.value)} />
        <label className="label" htmlFor="total">Total (fUSD)</label>
        <input id="total" aria-label="Total" className="input mono" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
        <label className="label" htmlFor="qty">Jumlah barang</label>
        <input id="qty" aria-label="Jumlah" type="number" min={1} className="input" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        <label className="label" htmlFor="shipby">Kirim paling lambat (unix)</label>
        <input id="shipby" aria-label="Kirim paling lambat" className="input mono" value={shipBy} onChange={(e) => setShipBy(e.target.value)} />
        <div className="actions">
          <button className="btn btn-primary" onClick={onSignCart}>Tanda tangani keranjang</button>
        </div>
        {share && (
          <div data-testid="cart-status" className="card" style={{ padding: 12 }}>
            <p className="notice">Keranjang ditandatangani. Bagikan tautan ini ke pembeli.</p>
            <label className="label" htmlFor="link">Tautan keranjang</label>
            <input id="link" readOnly aria-label="Tautan keranjang" className="input mono" value={link} onFocus={(e) => e.currentTarget.select()} />
            <div className="actions">
              <button className="btn" onClick={() => navigator.clipboard?.writeText(link).catch(() => undefined)}>Salin tautan</button>
            </div>
            <details>
              <summary className="notice" style={{ cursor: "pointer" }}>Detail teknis: JSON keranjang</summary>
              <textarea readOnly aria-label="JSON keranjang" className="textarea mono" rows={5}
                value={JSON.stringify(share, null, 2)} />
            </details>
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="s4">
        <h2 id="s4">4. Klaim kirim</h2>
        <label className="label" htmlFor="oid">ID order</label>
        <input id="oid" aria-label="ID order" className="input mono" value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder="ID order" />
        <label className="label" htmlFor="courier">Kurir</label>
        <input id="courier" aria-label="Kurir" className="input" value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Kurir (mis. JNE)" />
        <label className="label" htmlFor="waybill">Nomor resi</label>
        <input id="waybill" aria-label="Nomor resi" className="input mono" value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="Nomor resi" />
        <div className="actions">
          <button className="btn btn-primary" onClick={onShipClaim}>Kirim klaim kirim</button>
          <Link className="btn" href="/order">Lihat status order</Link>
        </div>
      </section>

      {txs.length > 0 && (
        <section className="card" aria-labelledby="txs" data-testid="tx-list">
          <h2 id="txs">Status transaksi</h2>
          <ul className="steps" style={{ gap: 10 }}>
            {txs.map((t) => (
              <li key={t.hash} data-testid="tx-row" style={{ gridTemplateColumns: "1fr" }}>
                <div>
                  <strong>{t.label}</strong>{" "}
                  <span className={`chip ${t.state === "ok" ? "chip-ok" : t.state === "failed" ? "chip-fail" : "chip-pending"}`}>
                    {t.state === "ok" ? "berhasil" : t.state === "failed" ? "gagal" : "menunggu"}
                  </span>
                  <p style={{ margin: "4px 0 0" }}><HashValue value={t.hash} /></p>
                  {t.reason && <p className="notice">{t.reason}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {msg && <p role="status" className="notice notice-error">{msg}</p>}
    </main>
  );
}
