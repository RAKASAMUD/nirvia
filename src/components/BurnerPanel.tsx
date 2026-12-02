"use client";

import { useEffect, useState } from "react";
import { formatEther, type Hex } from "viem";
import { HashValue } from "@/components/HashValue";
import { loadRaw, saveRaw } from "@/lib/pq/keystore";
import {
  createBurnerRecord, deriveBurner, openWindow, pqcRegistered, readGasQor, readWindow, registerPqc,
  type BurnerRecord, type WindowView,
} from "@/lib/chain/burner";

// Wallet burner (D15 diperluas, keputusan koordinator msg_8f2e140a411b).
// Kunci dibuat di browser, disimpan di IndexedDB, tidak pernah dikirim ke server.
// Langkah 3 (setup) ada di sini. Tombol Approve ada di BurnerApprove (langkah 4).
export const BURNER_KEY_ID = "burner";

type Props = {
  token?: Hex;
  onBuyer: (evm: Hex) => void;
  buyerNow?: string;
};

type Info = { evm: Hex; cosmos: string; gasQor: string; registered: boolean; window: WindowView | null };

export function BurnerPanel({ token, onBuyer, buyerNow }: Props) {
  const [rec, setRec] = useState<BurnerRecord | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadRaw<BurnerRecord>(BURNER_KEY_ID)
      .then((r) => setRec(r))
      .catch(() => setMsg("Browser storage is not accessible. The burner wallet cannot be created here."))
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
      setMsg(`Could not read the wallet status: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`);
    } finally {
      setBusy(false);
    }
  }

  async function onCreate() {
    const r = createBurnerRecord();
    try {
      await saveRaw(BURNER_KEY_ID, r);
    } catch {
      return setMsg("Failed to save the burner wallet in the browser.");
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
      result = res.code === 0 ? `${label} succeeded. Tx ${res.txhash}` : `${label} failed (code ${res.code}): ${res.log}`;
    } catch (e) {
      result = `${label} failed: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`;
    }
    await refresh(r);
    setMsg(result);
    setBusy(false);
  }

  if (!ready) return null;

  const live = info?.window?.live === true;

  const funded = !!info && Number(info.gasQor) > 0;
  const hasBuyer = !!info && buyerNow?.toLowerCase() === info.evm.toLowerCase();

  return (
    <section className="card" aria-labelledby="burner" data-testid="burner-panel" style={{ padding: 12 }}>
      <h3 id="burner" className="label" style={{ margin: 0 }}>Your buyer wallet (testnet, single use)</h3>

      {!rec && (
        <div className="actions">
          <button className="ui-btn ui-btn-primary" onClick={onCreate} disabled={busy}>Create my wallet</button>
        </div>
      )}

      {rec && !info && (
        <div className="actions">
          <button className="ui-btn ui-btn-primary" onClick={() => refresh()} disabled={busy}>Check status</button>
        </div>
      )}

      {rec && info && (
        <>
          <ul className="fields" style={{ listStyle: "none", padding: 0, margin: "8px 0" }} aria-label="Wallet setup">
            <li>{funded ? "✓" : "○"} Fee balance ready ({Number(info.gasQor).toFixed(2)} QOR)</li>
            <li>{info.registered ? "✓" : "○"} Wallet activated</li>
            <li data-testid="burner-window">{live && info.window ? `✓ Payments allowed (open, short time, ${info.window.remainingTxs} payment left)` : "○ Payments not allowed yet"}</li>
            <li>{hasBuyer ? "✓" : "○"} Used for this order</li>
          </ul>

          {!funded && (
            <p className="notice">This wallet has no balance for network fees yet. Send it some testnet QOR, then press Check status.</p>
          )}

          <div className="actions">
            {funded && !info.registered && (
              <button className="ui-btn ui-btn-primary" disabled={busy} onClick={() => run("Activate wallet", registerPqc)}>
                Activate wallet
              </button>
            )}
            {funded && info.registered && !live && (
              <button className="ui-btn ui-btn-primary" disabled={busy || !token}
                onClick={() => run("Allow payments", (r) => openWindow(r, token as Hex))}>
                Allow payments
              </button>
            )}
            {funded && info.registered && live && !hasBuyer && (
              <button className="ui-btn ui-btn-primary" onClick={() => onBuyer(info.evm)} disabled={busy}>Use this wallet</button>
            )}
            {(!funded || !info.registered || !live || hasBuyer) && (
              <button className="ui-btn ui-btn-ghost" onClick={() => refresh()} disabled={busy}>Check status</button>
            )}
          </div>

          <details style={{ marginTop: 8 }}>
            <summary className="note" style={{ cursor: "pointer" }}>Technical details</summary>
            <dl className="fields">
              <dt>Wallet address</dt><dd data-testid="burner-evm" data-full={info.evm}><HashValue value={info.evm} /></dd>
              <dt>Chain address (qor1)</dt><dd data-testid="burner-qor" data-full={info.cosmos}><HashValue value={info.cosmos} /></dd>
            </dl>
          </details>
        </>
      )}

      {msg && <p className="notice" role="status">{msg}</p>}
    </section>
  );
}
