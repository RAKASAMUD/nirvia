"use client";

import { useState } from "react";
import { createPublicClient, http, isAddressEqual, parseAbi, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";
import { txOutcome, fmtFusd } from "@/lib/chain/txstatus";
import { deriveBurner, openWindow, readWindow, writeFromBurner, type BurnerRecord } from "@/lib/chain/burner";
import { disputeAbi, previewVerdict, recoverReveal, type DisputeOrder } from "@/lib/chain/dispute";
import { loadRaw } from "@/lib/pq/keystore";
import { Button } from "@/components/ui/Button";
import { HashValue } from "@/components/HashValue";
import { LocalTime } from "@/components/LocalTime";
import { TxLoader } from "@/components/TxLoader";
import s from "./order.module.css";

const COURT = process.env.NEXT_PUBLIC_COURT as Hex | undefined;
const FUSD = process.env.NEXT_PUBLIC_FUSD as Hex | undefined;
const client = createPublicClient({ chain: qorechainTestnet, transport: http() });
const erc20 = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address who) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export type DisputableOrder = DisputeOrder & { buyer: Hex; state: number; shipBy: bigint; shippedAt: bigint };

type Step = { label: string; hash?: Hex; state: "pending" | "ok" | "failed"; note?: string };

// Sengketa dari burner pembeli: approve deposit ke Court lalu openDispute. Putusan terjadi di tx yang sama.
export function DisputePanel({ orderId, order, disputed, onDone }: { orderId: bigint; order: DisputableOrder; disputed: boolean; onDone: () => void }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);

  const hasClaim = order.shippedAt > 0n;
  // Waktu dibaca sekali saat panel tampil. Kontrak tetap memakai waktu blok saat tx masuk.
  const [now] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  const preview = previewVerdict(hasClaim, order.shipBy, order.shippedAt, now);
  const open = order.state === 1 || order.state === 2;

  function push(st: Step) {
    setSteps((xs) => [...xs.filter((x) => x.label !== st.label), st]);
  }

  async function sendTx(label: string, send: () => Promise<Hex>): Promise<boolean> {
    push({ label, state: "pending" });
    const hash = await send();
    push({ label, hash, state: "pending" });
    const o = await txOutcome(client, hash);
    push({ label, hash, state: o.state, note: o.state === "ok" ? undefined : o.reason });
    return o.state === "ok";
  }

  async function onStart() {
    if (!COURT || !FUSD) return push({ label: "Setup", state: "failed", note: "Court or fUSD address is not configured." });
    setBusy(true);
    setSteps([]);
    try {
      const rec = await loadRaw<BurnerRecord>("burner");
      if (!rec) throw new Error("No burner wallet in this browser. Create it on the Buyer page first.");
      const d = await deriveBurner(rec);
      if (!isAddressEqual(d.evm, order.buyer)) throw new Error("This browser's burner wallet is not the buyer of this order.");

      push({ label: "Read signed messages from chain", state: "pending" });
      const reveal = await recoverReveal(client, process.env.NEXT_PUBLIC_ESCROW as Hex, orderId, order);
      if ("error" in reveal) throw new Error(reveal.error);
      push({ label: "Read signed messages from chain", state: "ok", note: "Mandate, cart and ship claim match the hashes in escrow." });

      const [deposit, allowance, balance] = await Promise.all([
        client.readContract({ address: COURT, abi: disputeAbi, functionName: "deposit" }),
        client.readContract({ address: FUSD, abi: erc20, functionName: "allowance", args: [d.evm, COURT] }),
        client.readContract({ address: FUSD, abi: erc20, functionName: "balanceOf", args: [d.evm] }),
      ]);
      if (balance < deposit) throw new Error(`The deposit is ${fmtFusd(deposit)}. This wallet has ${fmtFusd(balance)}.`);
      const needApprove = allowance < deposit;

      // Jendela EVM harus mengizinkan fUSD dan Court. Jendela lama (hanya fUSD) tidak cukup untuk openDispute.
      const w = await readWindow(d.cosmos);
      const needTx = needApprove ? 2 : 1;
      if (!w.live || Number(w.remainingTxs) < needTx) {
        push({ label: "Open EVM window (fUSD + court, 2 tx)", state: "pending" });
        const r = await openWindow(rec, FUSD, [COURT]);
        if (r.code !== 0) throw new Error(`Opening the EVM window failed (code ${r.code}): ${r.log}`);
        push({ label: "Open EVM window (fUSD + court, 2 tx)", state: "ok", hash: r.txhash as Hex });
      }

      if (needApprove && !(await sendTx(`Approve ${fmtFusd(deposit)} deposit to the court`, () =>
        writeFromBurner(rec, { address: FUSD, abi: erc20, functionName: "approve", args: [COURT, deposit], gas: 300000n })))) return;

      const ok = await sendTx("Open dispute (decided in this tx)", () =>
        writeFromBurner(rec, {
          address: COURT, abi: disputeAbi, functionName: "openDispute",
          args: [orderId, 0, reveal.mandateMsg, reveal.cartMsg, reveal.shipMsg], gas: 400000n,
        }));
      if (ok) onDone();
    } catch (e) {
      push({ label: "Stopped", state: "failed", note: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    } finally {
      setBusy(false);
    }
  }

  let status: string | null = null;
  if (disputed) status = "This order already has a dispute. The verdict is below.";
  else if (!open) status = "Funds are no longer in escrow, so there is nothing to dispute.";
  else if (preview === "too-early") status = "No ship claim yet. You can dispute after the ship-by time.";

  return (
    <div className={s.dispute} data-testid="dispute-panel">
      <h3 className={s.h3}>Open a dispute</h3>
      <div className={s.clause}>
        <strong>Not shipped or shipped late</strong>
        <span>The only clause the court contract accepts. Deposit: 5 fUSD, from your burner wallet.</span>
      </div>

      {status ? (
        <p className={s.notice}>
          {status}
          {preview === "too-early" && !disputed && open && <> Ship by: <LocalTime unix={Number(order.shipBy)} />.</>}
        </p>
      ) : (
        <>
          <p className={s.notice} data-testid="dispute-preview">
            Expected result from the contract rule:{" "}
            <strong>{preview === "refund" ? "refund to you, merchant fined, deposit returned" : "dispute rejected, your deposit goes to the merchant"}</strong>.
          </p>
          <div className={s.actions}>
            <Button onClick={onStart} disabled={busy} variant={preview === "refund" ? "primary" : "secondary"}>
              {busy ? "Working…" : "Start dispute"}
            </Button>
          </div>
        </>
      )}

      {busy && <TxLoader label={steps.filter((st) => st.state === "pending").at(-1)?.label ?? "Working…"} />}
      {!busy && steps.length > 0 && (steps.some((st) => st.state === "failed")
        ? <TxLoader label="A step failed." state="fail" />
        : steps.every((st) => st.state === "ok") ? <TxLoader label="All steps confirmed." state="ok" /> : null)}

      {steps.length > 0 && (
        <ol className={s.txBox} data-testid="dispute-steps">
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
