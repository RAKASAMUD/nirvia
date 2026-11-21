"use client";

import { useState } from "react";
import { createPublicClient, http, isAddressEqual, keccak256, toHex, bytesToHex, hexToBytes, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { txOutcome } from "@/lib/chain/txstatus";
import { connectWallet, sendViaWallet } from "@/lib/chain/wallet";
import { deriveBurner, openWindow, readWindow, writeFromBurner, type BurnerRecord } from "@/lib/chain/burner";
import { returnAbi, returnMessage, returnStage } from "@/lib/chain/returns";
import { loadKey, loadRaw, ROOT } from "@/lib/pq/keystore";
import { signPayload } from "@/lib/pq/sign";
import { Button } from "@/components/ui/Button";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { TxLoader } from "@/components/TxLoader";
import s from "./order.module.css";

const ESCROW = process.env.NEXT_PUBLIC_ESCROW as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });

export type ReturnableOrder = { buyer: Hex; state: number; returnStatus: number; returnedAt: bigint; cartHash: Hex };
type Step = { label: string; hash?: Hex; state: "pending" | "ok" | "failed"; note?: string };

// Retur dari /order. Pembeli lewat burner (startReturn, claimReturnRefund); merchant lewat wallet (confirm/reject).
export function ReturnPanel({ orderId, order, returnWindow, onDone }: { orderId: bigint; order: ReturnableOrder; returnWindow: bigint; onDone: () => void }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  const stage = returnStage(order, now, returnWindow);

  const push = (st: Step) => setSteps((xs) => [...xs.filter((x) => x.label !== st.label), st]);

  async function track(label: string, send: () => Promise<Hex>) {
    push({ label, state: "pending" });
    const hash = await send();
    push({ label, hash, state: "pending" });
    const o = await txOutcome(client, hash);
    push({ label, hash, state: o.state, note: o.state === "ok" ? undefined : o.reason });
    if (o.state === "ok") onDone();
  }

  async function run(fn: () => Promise<void>) {
    if (!ESCROW || !FUSD) return push({ label: "Setup", state: "failed", note: "Escrow or fUSD address is not configured." });
    setBusy(true);
    setSteps([]);
    try {
      await fn();
    } catch (e) {
      push({ label: "Stopped", state: "failed", note: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    } finally {
      setBusy(false);
    }
  }

  // Burner pembeli dengan jendela EVM yang mengizinkan escrow.
  async function buyerBurner(): Promise<BurnerRecord> {
    const rec = await loadRaw<BurnerRecord>("burner");
    if (!rec) throw new Error("No burner wallet in this browser. Create it on the Buyer page first.");
    const d = await deriveBurner(rec);
    if (!isAddressEqual(d.evm, order.buyer)) throw new Error("This browser's burner wallet is not the buyer of this order.");
    const w = await readWindow(d.cosmos);
    if (!w.live || Number(w.remainingTxs) < 1) {
      push({ label: "Open EVM window (fUSD + escrow)", state: "pending" });
      const r = await openWindow(rec, FUSD as Hex, [ESCROW as Hex]);
      if (r.code !== 0) throw new Error(`Opening the EVM window failed (code ${r.code}): ${r.log}`);
      push({ label: "Open EVM window (fUSD + escrow)", state: "ok", hash: r.txhash as Hex });
    }
    return rec;
  }

  const onRequest = () => run(async () => {
    const key = await loadKey(ROOT);
    if (!key) throw new Error("The mandate key is not in this browser. Sign the return from the browser that signed the mandate.");
    const rec = await buyerBurner();
    const msg = returnMessage(orderId, order.cartHash);
    const sig = bytesToHex(signPayload(key.secretKey, hexToBytes(msg)));
    await track("Request return (signed with your mandate key)", () => writeFromBurner(rec, {
      address: ESCROW as Hex, abi: returnAbi, functionName: "startReturn", args: [orderId, msg, sig, bytesToHex(key.publicKey)], gas: 600000n,
    }));
  });

  const onClaim = () => run(async () => {
    const rec = await buyerBurner();
    await track("Claim refund", () => writeFromBurner(rec, { address: ESCROW as Hex, abi: returnAbi, functionName: "claimReturnRefund", args: [orderId], gas: 300000n }));
  });

  const asMerchant = (label: string, functionName: "confirmReturn" | "rejectReturn", args: unknown[]) => run(async () => {
    const account = await connectWallet();
    await track(label, () => sendViaWallet({ account, address: ESCROW as Hex, abi: returnAbi, functionName, args }));
  });

  if (stage === "unavailable") return null;

  return (
    <div className={s.dispute} data-testid="return-panel">
      <h3 className={s.h3}>Return</h3>

      {stage === "can-request" && (
        <>
          <p className={s.notice}>Ask for a return while the funds are still in escrow. The merchant has {Number(returnWindow) / 60} minutes to accept or reject; if they stay silent, you can claim the refund.</p>
          <div className={s.actions}><Button variant="secondary" onClick={onRequest} disabled={busy}>Request a return</Button></div>
        </>
      )}
      {stage === "pending" && (
        <>
          <p className={s.notice}>Return requested. The merchant can answer until <LocalTime unix={Number(order.returnedAt + returnWindow)} />.</p>
          <div className={s.actions}>
            <Button variant="secondary" onClick={() => asMerchant("Accept return (merchant)", "confirmReturn", [orderId])} disabled={busy}>Merchant: accept</Button>
            <Button variant="ghost" onClick={() => asMerchant("Reject return (merchant)", "rejectReturn", [orderId, keccak256(toHex("rejected in UI"))])} disabled={busy}>Merchant: reject</Button>
          </div>
        </>
      )}
      {stage === "claimable" && (
        <>
          <p className={s.notice}>The merchant did not answer in time. You can take the refund now.</p>
          <div className={s.actions}>
            <Button onClick={onClaim} disabled={busy}>Claim refund</Button>
            <Button variant="ghost" onClick={() => asMerchant("Accept return (merchant)", "confirmReturn", [orderId])} disabled={busy}>Merchant: accept</Button>
          </div>
        </>
      )}
      {stage === "rejected" && <p className={s.notice}>The merchant rejected the return. Funds stay in escrow and are released as normal.</p>}
      {stage === "refunded" && <p className={s.notice}>Return completed. Funds went back to the buyer.</p>}

      {busy && <TxLoader label={steps.filter((st) => st.state === "pending").at(-1)?.label ?? "Working…"} />}
      {!busy && steps.length > 0 && (steps.some((st) => st.state === "failed")
        ? <TxLoader label="A step failed." state="fail" />
        : steps.every((st) => st.state === "ok") ? <TxLoader label="All steps confirmed." state="ok" /> : null)}

      {steps.length > 0 && (
        <ol className={s.txBox} data-testid="return-steps">
          {steps.map((st) => (
            <li key={st.label}>
              <strong>{st.state === "ok" ? "✓" : st.state === "failed" ? "✕" : "…"} {st.label}</strong>
              {st.hash && <span className={s.txHash}> <HashValue value={st.hash} /></span>}
              {st.note && <span className={s.notice}> {st.note}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
