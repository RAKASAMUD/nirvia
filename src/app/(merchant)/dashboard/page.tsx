"use client";

import { useState } from "react";
import { createPublicClient, http, keccak256, stringToHex, toHex, hexToBytes, type Hex } from "viem";
import { generateBuyerKey, signPayload, type BuyerKey } from "@/lib/pq/sign";
import { loadKey, saveKey, MERCHANT } from "@/lib/pq/keystore";
import { buildCart, encodeCart, encodeShipClaim, attributesHashOf } from "@/lib/mandate/encode";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { approveCeiling } from "@/lib/mandate/approve";

const REGISTRY = process.env.NEXT_PUBLIC_REGISTRY as Hex | undefined;
const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02" as Hex;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

const registryAbi = [
  { type: "function", name: "minBond", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "isActive", inputs: [{ name: "who", type: "address" }], outputs: [{ type: "bool" }], stateMutability: "view" },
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

export default function MerchantDashboard() {
  const [key, setKey] = useState<BuyerKey | null>(null);
  const [merchant, setMerchant] = useState("");
  const [status, setStatus] = useState<{ active: boolean; possession: boolean; minBond: bigint } | null>(null);
  const [name, setName] = useState("");
  const [bond, setBond] = useState("");
  const [intentHash, setIntentHash] = useState("");
  const [attrs, setAttrs] = useState("size=M");
  const [total, setTotal] = useState("2000000");
  const [qty, setQty] = useState(1);
  const [shipBy, setShipBy] = useState("1794995000");
  const [share, setShare] = useState<CartShare | null>(null);
  const [orderId, setOrderId] = useState("");
  const [courier, setCourier] = useState("");
  const [waybill, setWaybill] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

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
    const [active, minBond, pq] = await Promise.all([
      client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "isActive", args: [addr] }),
      client.readContract({ address: REGISTRY, abi: registryAbi, functionName: "minBond" }),
      client.readContract({ address: PQC_KEY_STATUS, abi: pqcKeyStatusAbi, functionName: "pqcKeyStatus", args: [addr] }),
    ]);
    // Kontrak tetap yang memutus. Cek ini hanya untuk UX.
    setStatus({ active, possession: pq[3], minBond });
    setBond(minBond.toString());
  }

  async function onRegister() {
    setMsg(null);
    if (!key || !REGISTRY || !FUSD || !ADDR.test(merchant)) return setMsg("Kunci, wallet, dan konfigurasi harus lengkap.");
    try {
      const handle = keccak256(stringToHex(name));
      const kemKeyRef = keccak256(toHex(key.publicKey));
      await approveCeiling({ token: FUSD, spender: REGISTRY, amount: BigInt(bond), buyer: merchant as Hex });
      const tx = await sendViaWallet({
        account: merchant as Hex, address: REGISTRY, abi: registryAbi, functionName: "registerMerchant",
        args: [handle, kemKeyRef, BigInt(bond)],
      });
      setMsg(`Pendaftaran dikirim: ${tx}`);
    } catch (e) {
      setMsg(e instanceof Error && e.message === "NO_WALLET" ? "Pasang wallet EVM untuk mendaftar." : "Pendaftaran gagal atau ditolak.");
    }
  }

  function onSignCart() {
    setMsg(null);
    if (!key || !ESCROW || !ADDR.test(merchant)) return setMsg("Kunci, alamat merchant, dan escrow harus ada.");
    if (!/^0x[0-9a-fA-F]{64}$/.test(intentHash)) return setMsg("Isi intentHash (keccak256 mandat) dari pembeli.");
    const attributes = Object.fromEntries(attrs.split(",").map((kv) => kv.split("=").map((s) => s.trim())) as [string, string][]);
    const cart = buildCart({
      escrow: ESCROW, merchant: merchant as Hex, intentHash: intentHash as Hex, total, unitPrice: total, qty,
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
      setMsg(`Klaim kirim dikirim: ${tx}`);
    } catch (e) {
      setMsg(e instanceof Error && e.message === "NO_WALLET" ? "Pasang wallet EVM untuk mengirim klaim." : "Klaim kirim gagal atau ditolak.");
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <h1 className="text-2xl font-semibold">Dasbor merchant</h1>

      <section className="space-y-2">
        <h2 className="font-medium">1. Wallet dan kunci</h2>
        <button className="rounded border px-3 py-1" onClick={async () => setMerchant(await connectWallet().catch(() => ""))}>Hubungkan wallet</button>
        <input aria-label="Alamat wallet merchant" className="w-full rounded border p-2 font-mono text-sm" value={merchant}
          onChange={(e) => setMerchant(e.target.value.trim())} placeholder="0x..." />
        <button className="rounded border px-3 py-1" onClick={onKey}>Buat atau muat kunci ML-DSA</button>
        {key && <p data-testid="merchant-key" className="text-xs">Kunci merchant tersimpan di browser ini.</p>}
        <p className="text-xs text-neutral-500">
          Peringatan MVP: kunci privat disimpan di IndexedDB browser ini. Kunci tidak pernah dikirim ke server.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">2. Status dan pendaftaran</h2>
        <button className="rounded border px-3 py-1" onClick={onCheck}>Cek status</button>
        {status && (
          <div className="text-sm" data-testid="reg-status">
            <p>Terdaftar aktif: {status.active ? "ya" : "belum"}</p>
            <p>Kepemilikan kunci PQC terbukti: {status.possession ? "ya" : "belum"}</p>
            {!status.possession && (
              <p className="text-amber-700">
                Daftarkan kunci ML-DSA ke chain dulu. Kontrak menolak pendaftaran tanpa kepemilikan terbukti.
              </p>
            )}
          </div>
        )}
        <label className="block text-sm">Nama toko</label>
        <input aria-label="Nama toko" className="w-full rounded border p-2 text-sm" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="block text-sm">Bond (satuan dasar fUSD)</label>
        <input aria-label="Bond" className="w-full rounded border p-2 font-mono text-sm" value={bond} onChange={(e) => setBond(e.target.value)} />
        <button className="rounded border px-3 py-1" onClick={onRegister}>Daftar (setujui bond, lalu daftar)</button>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">3. Keranjang</h2>
        <label className="block text-sm">intentHash (keccak256 mandat, dari pembeli)</label>
        <input aria-label="intentHash" className="w-full rounded border p-2 font-mono text-xs" value={intentHash} onChange={(e) => setIntentHash(e.target.value.trim())} />
        <label className="block text-sm">Atribut (kunci=nilai, pisah koma)</label>
        <input aria-label="Atribut" className="w-full rounded border p-2 text-sm" value={attrs} onChange={(e) => setAttrs(e.target.value)} />
        <label className="block text-sm">Total (satuan dasar)</label>
        <input aria-label="Total" className="w-full rounded border p-2 font-mono text-sm" value={total} onChange={(e) => setTotal(e.target.value)} />
        <label className="block text-sm">Jumlah</label>
        <input aria-label="Jumlah" type="number" min={1} className="w-full rounded border p-2 text-sm" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        <label className="block text-sm">Kirim paling lambat (unix)</label>
        <input aria-label="Kirim paling lambat" className="w-full rounded border p-2 font-mono text-sm" value={shipBy} onChange={(e) => setShipBy(e.target.value)} />
        <button className="rounded border px-3 py-1" onClick={onSignCart}>Tanda tangani keranjang</button>
        {share && (
          <div data-testid="cart-status" className="space-y-1">
            <p className="text-sm">Keranjang ditandatangani. Bagikan JSON ini ke pembeli.</p>
            <textarea readOnly aria-label="JSON keranjang" className="w-full rounded border p-2 font-mono text-xs" rows={5}
              value={JSON.stringify(share, null, 2)} />
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">4. Klaim kirim</h2>
        <input aria-label="ID order" className="w-full rounded border p-2 text-sm" value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder="ID order" />
        <input aria-label="Kurir" className="w-full rounded border p-2 text-sm" value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Kurir (mis. JNE)" />
        <input aria-label="Nomor resi" className="w-full rounded border p-2 text-sm" value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="Nomor resi" />
        <button className="rounded border px-3 py-1" onClick={onShipClaim}>Kirim klaim kirim</button>
      </section>

      {msg && <p role="status" className="break-all text-sm">{msg}</p>}
    </main>
  );
}

