import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

// Bilah putih untuk halaman app setelah login: logo kiri, pil wallet kanan. Tanpa tab navigasi
// (buyer dan merchant adalah dua akun berbeda; setiap halaman punya jalannya sendiri).
export function AppHeader({ wallet }: { wallet?: ReactNode }) {
  return (
    <header className="app-header">
      <Link href="/" className="app-logo" aria-label="Nirvia home">
        <Image src="/logo-mark.png" alt="" width={32} height={32} className="app-logo-mark" />
        <span className="app-logo-text">Nirvia</span>
      </Link>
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
