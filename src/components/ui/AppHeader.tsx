import Link from "next/link";
import type { ReactNode } from "react";

export type AppTab = "buyer" | "merchant" | "orders";

const TABS: { key: AppTab; label: string; href: string }[] = [
  { key: "buyer", label: "Buyer", href: "/mandate" },
  { key: "merchant", label: "Merchant", href: "/dashboard" },
  { key: "orders", label: "Orders", href: "/order" },
];

// Bilah putih penuh: logo kiri, tab di tengah, pil wallet kanan. Dipakai semua halaman app (bukan landing).
export function AppHeader({ active, wallet }: { active?: AppTab; wallet?: ReactNode }) {
  return (
    <header className="app-header">
      <Link href="/" className="app-logo" aria-label="Nirvia home">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
        <span className="app-logo-text">Nirvia</span>
      </Link>
      <nav className="app-tabs" aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.key} href={t.href} className="app-tab" aria-current={active === t.key ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="app-wallet-slot">{wallet}</div>
    </header>
  );
}

// Pil wallet: titik hijau + teks label. Pakai untuk alamat, "Guest view", atau "Not connected".
export function WalletPill({ children }: { children: ReactNode }) {
  return (
    <span className="app-wallet" data-testid="wallet-pill">
      <span className="app-wallet-dot" aria-hidden="true" />
      {children}
    </span>
  );
}
