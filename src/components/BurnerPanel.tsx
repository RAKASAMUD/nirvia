"use client";

import { useEffect, useState } from "react";
import { createPublicClient, http, formatEther, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { txOutcome, fmtFusd, type TxState } from "@/lib/chain/txstatus";
import { HashValue } from "@/components/HashValue";
import { loadRaw, saveRaw } from "@/lib/pq/keystore";
import {
  approveFromBurner, createBurnerRecord, deriveBurner, openWindow, pqcRegistered, readGasQor, readWindow, registerPqc,
  type BurnerRecord, type WindowView,
} from "@/lib/chain/burner";

// Wallet burner (D15 diperluas, keputusan koordinator msg_8f2e140a411b).
// Kunci dibuat di browser, disimpan di IndexedDB, tidak pernah dikirim ke server.
const KEY_ID = "burner";
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

type Props = {
  token?: Hex;
  spender?: Hex;
  amount?: bigint | null;
  onBuyer: (evm: Hex) => void;
};

type Info = { evm: Hex; cosmos: string; gasQor: string; registered: boolean; window: WindowView | null };

export function BurnerPanel({ token, spender, amount, onBuyer }: Props) {
  const [rec, setRec] = useState<BurnerRecord | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [approve, setApprove] = useState<{ hash: Hex; state: TxState; reason?: string } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadRaw<BurnerRecord>(KEY_ID)
      .then((r) => setRec(r))
      .catch(() => setMsg("Penyimpanan browser tidak bisa diakses. Wallet burner tidak bisa dibuat di sini."))
      .finally(() => setReady(true));
  }, []);

  async function refresh(r: BurnerRecord = rec as BurnerRecord) {
    setBusy(true);
    setMsg(null);
    try {
      const d = await deriveBurner(r);
      const [gas, registered, window] = await Promise.all([readGasQor(d.evm), pqcRegistered(d.cosmos), readWindow(d.cosmos)]);
      const gasQor = formatEther(gas);
      setInfo({ evm: d.evm, cosmos: d.cosmos, gasQor, registered, window });
    } catch (e) {
      setMsg(`Status belum terbaca dari chain: ${e instanceof Error ? e.message.slice(0, 160) : "tidak diketahui"}`);
    } finally {
      setBusy(false);
    }
  }

  async function onCreate() {
    const r = createBurnerRecord();
    try {
      await saveRaw(KEY_ID, r);
    } catch {
      return setMsg("Gagal menyimpan wallet burner di browser.");
    }
    setRec(r);
    await refresh(r);
  }

  // refresh() mengosongkan pesan, jadi hasil ditulis SETELAH refresh.
  async function run(label: string, fn: (r: BurnerRecord) => Promise<{ code: number; log: string; txhash: string }>) {
    const r = rec as BurnerRecord;
    setBusy(true);
    setMsg(`${label}…`);
    let result: string;
    try {
      const res = await fn(r);
      result = res.code === 0 ? `${label} berhasil. Tx ${res.txhash}` : `${label} gagal (kode ${res.code}): ${res.log}`;
    } catch (e) {
      result = `${label} gagal: ${e instanceof Error ? e.message.slice(0, 160) : "tidak diketahui"}`;
    }
    await refresh(r);
    setMsg(result);
    setBusy(false);
  }

  async function onApprove() {
    if (!rec || !token || !spender || !amount) return;
    setBusy(true);
    try {
      const hash = await approveFromBurner(rec, token, spender, amount);
      setApprove({ hash, state: "pending" });
      const o = await txOutcome(client, hash);
      setApprove({ hash, state: o.state, reason: o.reason });
    } catch (e) {
      setApprove({ hash: "0x" as Hex, state: "failed", reason: e instanceof Error ? e.message.slice(0, 160) : "gagal" });
    } finally {
      setBusy(false);
    }
    if (rec) await refresh(rec);
  }

  if (!ready) return null;

  const live = info?.window?.live === true;
  const chipApprove = approve?.state === "ok" ? "chip-ok" : approve?.state === "failed" ? "chip-fail" : "chip-pending";

  return (
    <section className="card" aria-labelledby="burner" data-testid="burner-panel" style={{ padding: 12 }}>
      <h3 id="burner" className="label" style={{ margin: 0 }}>Wallet burner pembeli (testnet)</h3>
      <p className="notice notice-error" role="note">
        Wallet testnet sekali pakai. Jangan pernah dipakai untuk aset sungguhan. Hapus data situs = kunci hilang.
      </p>

      {!rec && (
        <div className="actions">
          <button className="btn btn-primary" onClick={onCreate} disabled={busy}>Buat wallet burner</button>
        </div>
      )}

      {rec && !info && (
        <div className="actions">
          <button className="btn" onClick={() => refresh()} disabled={busy}>Cek status</button>
        </div>
      )}

      {rec && info && (
        <>
          <dl className="fields">
            <dt>Alamat EVM</dt><dd data-testid="burner-evm" data-full={info.evm}><HashValue value={info.evm} /></dd>
            <dt>Alamat qor1</dt><dd data-testid="burner-qor" data-full={info.cosmos}><HashValue value={info.cosmos} /></dd>
            <dt>Saldo gas</dt><dd className="mono">{info.gasQor} QOR</dd>
            <dt>Kunci ML-DSA</dt><dd>{info.registered ? "terdaftar" : "belum terdaftar"}</dd>
            <dt>Jendela EVM</dt>
            <dd data-testid="burner-window">
              {live && info.window
                ? `terbuka · sisa ${info.window.remainingBlocks} blok, ${info.window.remainingTxs} tx`
                : "tertutup"}
            </dd>
          </dl>

          {Number(info.gasQor) === 0 && (
            <p className="notice">Isi saldo QOR testnet ke alamat qor1 di atas dulu. Membuka jendela dan mendaftarkan kunci butuh gas.</p>
          )}

          <div className="actions">
            <button className="btn" onClick={() => refresh()} disabled={busy}>Cek status</button>
            <button className="btn" onClick={() => onBuyer(info.evm)} disabled={busy}>Pakai sebagai pembeli</button>
          </div>

          <div className="actions">
            {!info.registered && (
              <button className="btn" disabled={busy || Number(info.gasQor) === 0}
                onClick={() => run("Daftarkan kunci ML-DSA", registerPqc)}>
                Daftarkan kunci ML-DSA
              </button>
            )}
            {info.registered && !live && (
              <button className="btn btn-primary" disabled={busy || Number(info.gasQor) === 0 || !token}
                onClick={() => run("Buka jendela (fUSD saja, 1 tx, 0.1 QOR)", (r) => openWindow(r, token as Hex))}>
                Buka jendela EVM
              </button>
            )}
            {live && (
              <button className="btn btn-primary" disabled={busy || !token || !spender || !amount}
                onClick={onApprove}>
                Setujui fUSD ke escrow{amount ? ` (${fmtFusd(amount)})` : ""}
              </button>
            )}
          </div>

          {approve && (
            <div data-testid="burner-approve">
              <span className={`chip ${chipApprove}`}>
                {approve.state === "ok" ? "approve berhasil" : approve.state === "failed" ? "approve gagal" : "approve menunggu"}
              </span>
              {approve.hash !== "0x" && <p data-testid="burner-approve-hash" data-full={approve.hash} style={{ margin: "4px 0 0" }}><HashValue value={approve.hash} label="approve" /></p>}
              {approve.reason && <p className="notice">{approve.reason}</p>}
            </div>
          )}
        </>
      )}

      {msg && <p className="notice" role="status">{msg}</p>}
    </section>
  );
}
