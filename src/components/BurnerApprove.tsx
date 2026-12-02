"use client";

import { useEffect, useState } from "react";
import { createPublicClient, http, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { txOutcome, fmtFusd, type TxState } from "@/lib/chain/txstatus";
import { TxLoader } from "@/components/TxLoader";
import { HashValue } from "@/components/HashValue";
import { BURNER_KEY_ID } from "@/components/BurnerPanel";
import { loadRaw } from "@/lib/pq/keystore";
import { approveFromBurner, deriveBurner, openWindow, pqcRegistered, readWindow, registerPqc, type BurnerRecord } from "@/lib/chain/burner";
import { approveBlock } from "@/lib/chain/approve-gate";

const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

// Langkah 4: approve fUSD ke escrow dari burner. Tombol aktif hanya kalau burner = buyer di mandat (lihat approve-gate).
type Props = { token: Hex; spender: Hex; amount: bigint; signedBuyer: Hex; onApproved?: (hash: Hex) => void };
type Approve = { hash: Hex; state: TxState; reason?: string };

export function BurnerApprove({ token, spender, amount, signedBuyer, onApproved }: Props) {
  const [rec, setRec] = useState<BurnerRecord | null>(null);
  const [evm, setEvm] = useState<Hex | null>(null);
  const [windowLive, setWindowLive] = useState<boolean | null>(null);
  const [registered, setRegistered] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [approve, setApprove] = useState<Approve | null>(null);

  async function refresh(r: BurnerRecord) {
    try {
      const d = await deriveBurner(r);
      const [w, reg] = await Promise.all([readWindow(d.cosmos), pqcRegistered(d.cosmos)]);
      setRegistered(reg);
      setEvm(d.evm);
      setWindowLive(w.live);
      setMsg(null);
    } catch (e) {
      setMsg(`Could not read the wallet status: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`);
    }
  }

  useEffect(() => {
    loadRaw<BurnerRecord>(BURNER_KEY_ID)
      .then((r) => {
        setRec(r);
        if (r) return refresh(r);
      })
      .catch(() => setMsg("Browser storage is not accessible. Your wallet cannot be read here."))
      .finally(() => setReady(true));
  }, []);

  // Wallet bisa dibuka window-nya di kotak lain (atau kedaluwarsa). Baca ulang status tiap 4 detik, kecuali sedang kirim approve.
  useEffect(() => {
    if (!rec || busy) return;
    const t = setInterval(() => void refresh(rec), 4000);
    return () => clearInterval(t);
  }, [rec, busy]);

  const block = ready
    ? approveBlock({
        hasBurner: rec !== null,
        burnerEvm: evm,
        signedBuyer,
        windowLive,
        hasToken: !!token,
        amount,
      })
    : "Loading";

  // Langkah 3 yang terlewat: aktifkan wallet atau buka izin bayar langsung dari sini.
  async function onSetup() {
    if (!rec) return;
    setBusy(true);
    setMsg(registered ? "Allowing payments…" : "Activating wallet…");
    try {
      const res = registered ? await openWindow(rec, token) : await registerPqc(rec);
      if (res.code !== 0) setMsg(`Failed (code ${res.code}): ${res.log}`);
      else setMsg(null);
    } catch (e) {
      setMsg(`Failed: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`);
    }
    await refresh(rec);
    setBusy(false);
  }

  async function onApprove() {
    if (!rec || block) return;
    setBusy(true);
    try {
      const hash = await approveFromBurner(rec, token, spender, amount);
      setApprove({ hash, state: "pending" });
      const o = await txOutcome(client, hash);
      setApprove({ hash, state: o.state, reason: o.reason });
      if (o.state === "ok") onApproved?.(hash);
    } catch (e) {
      setApprove({ hash: "0x" as Hex, state: "failed", reason: e instanceof Error ? e.message.slice(0, 160) : "gagal" });
    } finally {
      setBusy(false);
    }
    await refresh(rec);
  }

  const chip = approve?.state === "ok" ? "chip-ok" : approve?.state === "failed" ? "chip-fail" : "chip-pending";

  return (
    <section className="card" aria-labelledby="burner-approve-h" data-testid="burner-approve-panel" style={{ padding: 12 }}>
      <h3 id="burner-approve-h" className="label" style={{ margin: 0 }}>Let the escrow hold your fUSD</h3>
      <dl className="fields">
        <dt>Your wallet</dt><dd>{evm ? <HashValue value={evm} /> : "-"}</dd>
        <dt>Payments</dt><dd data-testid="burner-approve-window">{windowLive === null ? "-" : windowLive ? "open" : "closed"}</dd>
      </dl>

      {block && block !== "Loading" && <p className="notice" role="note">{block}</p>}

      {rec && windowLive === false && evm?.toLowerCase() === signedBuyer?.toLowerCase() && (
        <div className="actions">
          <button className="ui-btn ui-btn-primary" disabled={busy || registered === null} onClick={onSetup} data-testid="approve-setup">
            {registered ? "Allow payments" : "Activate wallet"}
          </button>
        </div>
      )}

      <div className="actions">
        <button className="ui-btn ui-btn-primary ui-btn-wrap" disabled={busy || block !== null} onClick={onApprove}>
          Approve fUSD to escrow ({fmtFusd(amount)})
        </button>
      </div>

      {approve && (
        <div data-testid="burner-approve">
          <span className={`chip ${chip}`}>
            {approve.state === "ok" ? "approve succeeded" : approve.state === "failed" ? "approve failed" : "approve pending"}
          </span>
          {approve.hash !== "0x" && <p data-testid="burner-approve-hash" data-full={approve.hash} style={{ margin: "4px 0 0" }}><HashValue value={approve.hash} label="approve" /></p>}
          {approve.reason && <p className="notice">{approve.reason}</p>}
        </div>
      )}

      {approve?.state === "pending" && <TxLoader label="Waiting for the approve transaction…" />}
      {approve && approve.state !== "pending" && (
        <TxLoader label={approve.state === "ok" ? "Approve confirmed." : "Approve failed."} state={approve.state === "ok" ? "ok" : "fail"} />
      )}

      {msg && <p className="notice" role="status">{msg}</p>}
    </section>
  );
}
