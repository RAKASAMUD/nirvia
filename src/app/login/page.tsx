"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useMerchantGate } from "@/lib/auth-gate-hook";
import { MascotViewer } from "@/components/mascot/MascotViewer";
import s from "./login.module.css";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function Arrow() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  );
}

// Masuk: wallet (MetaMask atau wallet EVM lain) atau tamu. Logika dari useMerchantGate; halaman ini hanya tampilan.
export default function LoginPage() {
  const g = useMerchantGate();
  const router = useRouter();
  const { account, chainOk, ready } = g;

  // Sudah punya sesi wallet di chain yang benar: langsung ke dashboard.
  useEffect(() => {
    if (ready && account && chainOk) router.replace("/dashboard");
  }, [ready, account, chainOk, router]);

  function asGuest() {
    g.continueAsGuest();
    router.push("/dashboard");
  }

  return (
    <div className={`app-shell ${s.shell}`}>
      <aside className={s.panel} aria-label="Nirvia agent">
        <div className={s.glow} aria-hidden="true" />
        <p className={s.panelTitle}>Meet your agent.</p>
        <div className={s.owl}>
          <MascotViewer variant="hero" />
        </div>
      </aside>

      <main className={s.column}>
        <Link href="/" className={s.brand} aria-label="Nirvia home">
          <Image src="/logo-mark.png" alt="" width={36} height={36} className={s.brandMark} />
          <span>Nirvia</span>
        </Link>

        <div className={s.body}>
          <div className={s.stack}>
            <h1 className={s.h1}>Sign in</h1>

            <div className={s.options}>
              <p className={s.group}>Buyer</p>
              <Link href="/mandate" className={`${s.option} ${s.optionMain}`} data-testid="login-buyer">
                <span className={`${s.icon} ${s.iconMain}`}>
                  <Icon><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></Icon>
                </span>
                <span className={s.text}>
                  <span className={s.title}>Buyer</span>
                  <span className={s.hint}>Chat with the agent. Creates a burner key in this browser. No wallet needed.</span>
                </span>
                <span className={`${s.arrow} ${s.arrowMain}`}><Arrow /></span>
              </Link>

              <p className={s.group}>Merchant</p>
              <button type="button" className={s.option} onClick={g.connect} data-testid="login-metamask">
                <span className={`${s.icon} ${s.iconMain}`}>
                  <Icon><rect x="1" y="4" width="22" height="16" rx="2" /><path d="M1 10h22" /></Icon>
                </span>
                <span className={s.text}>
                  <span className={s.title}>MetaMask</span>
                  <span className={s.hint}>Your store wallet. Recommended, every flow is tested with it.</span>
                </span>
                <span className={`${s.arrow} ${s.arrowMain}`}><Arrow /></span>
              </button>

              <button type="button" className={s.option} onClick={g.connect} data-testid="login-other">
                <span className={s.icon}>
                  <Icon><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></Icon>
                </span>
                <span className={s.text}>
                  <span className={s.title}>Other EVM wallets</span>
                  <span className={s.hint}>Any injected wallet on QoreChain testnet.</span>
                </span>
                <span className={s.arrow}><Arrow /></span>
              </button>
            </div>

            {g.error && <p role="status" className={s.error} data-testid="login-error">{g.error}</p>}
            {account && !chainOk && ready && (
              <p role="status" className={s.error} data-testid="login-chain">
                Your wallet is on another network.{" "}
                <button type="button" onClick={g.switchChain} data-testid="login-switch" style={{ font: "inherit", textDecoration: "underline", background: "none", border: 0, padding: 0, cursor: "pointer", color: "inherit" }}>
                  Switch to QoreChain testnet
                </button>
              </p>
            )}

            <div className={s.or} aria-hidden="true"><span /><em>or</em><span /></div>

            <button type="button" className={`${s.option} ${s.guest}`} onClick={asGuest} data-testid="login-guest">
              <span className={`${s.icon} ${s.iconGuest}`}>
                <Icon><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></Icon>
              </span>
              <span className={s.text}>
                <span className={s.title}>Continue as guest</span>
                <span className={s.hint}>Read-only view of the demo merchant. No wallet needed.</span>
              </span>
              <span className={s.arrow}><Arrow /></span>
            </button>

            <ul className={s.notes}>
              <li>
                <Icon><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" /></Icon>
                We never see your keys. Connecting is free.
              </li>
              <li>
                <Icon><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></Icon>
                Running on QoreChain testnet. fUSD has zero value.
              </li>
            </ul>
          </div>
        </div>
      </main>
    </div>
  );
}
