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
};

type Info = { evm: Hex; cosmos: string; gasQor: string; registered: boolean; window: WindowView | null };

export function BurnerPanel({ token, onBuyer }: Props) {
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
      setMsg(`Status not read from chain: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`);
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

  return (
    <section className="card" aria-labelledby="burner" data-testid="burner-panel" style={{ padding: 12 }}>
      <h3 id="burner" className="label" style={{ margin: 0 }}>Buyer burner wallet (testnet)</h3>
      <p className="notice notice-error" role="note">
        Single-use testnet wallet. Never use it for real assets. Clearing site data = the key is lost.
      </p>

      {!rec && (
        <div className="actions">
          <button className="ui-btn ui-btn-primary" onClick={onCreate} disabled={busy}>Create burner wallet</button>
        </div>
      )}

      {rec && !info && (
        <div className="actions">
          <button className="ui-btn ui-btn-ghost" onClick={() => refresh()} disabled={busy}>Check status</button>
        </div>
      )}

      {rec && info && (
        <>
          <dl className="fields">
            <dt>EVM address</dt><dd data-testid="burner-evm" data-full={info.evm}><HashValue value={info.evm} /></dd>
            <dt>qor1 address</dt><dd data-testid="burner-qor" data-full={info.cosmos}><HashValue value={info.cosmos} /></dd>
            <dt>Gas balance</dt><dd className="mono">{info.gasQor} QOR</dd>
            <dt>ML-DSA key</dt><dd>{info.registered ? "registered" : "not registered"}</dd>
            <dt>EVM window</dt>
            <dd data-testid="burner-window">
              {live && info.window
                ? `open · ${info.window.remainingBlocks} blocks, ${info.window.remainingTxs} tx left`
                : "closed"}
            </dd>
          </dl>

          {Number(info.gasQor) === 0 && (
            <p className="notice">Fund the qor1 address above with testnet QOR first. Opening the window and registering the key need gas.</p>
          )}

          <div className="actions">
            <button className="ui-btn ui-btn-ghost" onClick={() => refresh()} disabled={busy}>Check status</button>
            <button className="ui-btn ui-btn-ghost" onClick={() => onBuyer(info.evm)} disabled={busy}>Use as buyer</button>
          </div>

          <div className="actions">
            {!info.registered && (
              <button className="ui-btn ui-btn-ghost" disabled={busy || Number(info.gasQor) === 0}
                onClick={() => run("Register ML-DSA key", registerPqc)}>
                Register ML-DSA key
              </button>
            )}
            {info.registered && !live && (
              <button className="ui-btn ui-btn-primary" disabled={busy || Number(info.gasQor) === 0 || !token}
                onClick={() => run("Open window (fUSD only, 1 tx, 0.1 QOR)", (r) => openWindow(r, token as Hex))}>
                Open EVM window
              </button>
            )}
          </div>
        </>
      )}

      {msg && <p className="notice" role="status">{msg}</p>}
    </section>
  );
}
