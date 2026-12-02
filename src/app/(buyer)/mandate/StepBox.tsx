"use client";

import { useEffect, useState } from "react";
import s from "./chat.module.css";

export const STEPS = ["Burner key", "Instruction", "Sign the mandate", "Approve escrow", "Accept merchant offer"] as const;

// Petunjuk satu kalimat untuk langkah yang sedang aktif (bukan daftar tombol).
const HINTS = [
  "Press Create key. It stays in this browser.",
  "Type what you want to buy in the chat, then Send.",
  "Press the blue button in the wallet box until all 4 items have a check. Then press Sign mandate.",
  "Press Approve fUSD to escrow. Wait for the green check.",
  "Press Request cart, then Accept and lock.",
] as const;

// Kotak langkah kecil: "STEP a OF 5", progress bar, lima langkah (done / now / locked). Bisa diciutkan; di mobile jadi pil kecil.
// `current` = 1..5 langkah yang sedang aktif. `finished` = semua langkah selesai (offer diterima).
export function StepBox({ current, finished }: { current: number; finished: boolean }) {
  const [open, setOpen] = useState(true);

  // Di layar sempit mulai dalam keadaan ciut (pil). Dibaca setelah mount supaya tidak beda dengan HTML server.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- membaca media query browser, hanya mungkin setelah mount
    if (window.matchMedia("(max-width: 760px)").matches) setOpen(false);
  }, []);

  const shown = finished ? 5 : current;
  const pct = finished ? 100 : ((current - 1) / 5) * 100;

  return (
    <aside className={`${s.steps} ${open ? "" : s.stepsClosed}`} aria-label="Progress" data-testid="step-box">
      <button
        type="button"
        className={s.stepsHead}
        aria-expanded={open}
        aria-controls="step-list"
        onClick={() => setOpen((o) => !o)}
      >
        <span className={s.stepCounter} data-testid="step-counter">STEP {shown} OF 5</span>
        <svg className={s.caret} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 15l-6-6-6 6" />
        </svg>
      </button>
      <div className={s.progress} role="progressbar" aria-valuemin={0} aria-valuemax={5} aria-valuenow={finished ? 5 : current - 1} aria-label="Steps done">
        <span className={s.progressFill} style={{ width: `${pct}%` }} />
      </div>
      <ol id="step-list" className={s.stepList} hidden={!open}>
        {STEPS.map((label, i) => {
          const n = i + 1;
          const state = finished || n < current ? "done" : n === current ? "now" : "locked";
          return (
            <li key={label} className={`${s.stepItem} ${state === "now" ? s.stepNow : ""}`} data-state={state} aria-current={state === "now" ? "step" : undefined}>
              <span className={`${s.marker} ${s[`marker_${state}`]}`} aria-hidden="true">
                {state === "done" && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                )}
                {state === "locked" && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                )}
              </span>
              <span className={s.stepLabel}>
                {label}
                {state === "now" && !finished && <span className={s.stepHint}>{HINTS[i]}</span>}
                <span className={s.srOnly}> ({state === "done" ? "done" : state === "now" ? "now" : "locked"})</span>
              </span>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
