"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

export type HeaderTab = { key: string; label: string; href: string };

// Floating glass pill at the top center. Shrinks after the page scrolls.
export function FloatingHeader({
  active,
  tabs,
  wallet,
  landing = false,
}: {
  active: string;
  tabs: HeaderTab[];
  wallet?: ReactNode;
  // Landing: on phones the section links hide so the pill still fits with the button.
  landing?: boolean;
}) {
  const [shrunk, setShrunk] = useState(false);

  useEffect(() => {
    function onScroll() {
      setShrunk(window.scrollY > 80);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`ui-header${shrunk ? " is-shrunk" : ""}${landing ? " is-landing" : ""}`}>
      <nav className="ui-header-pill" aria-label="Main">
        <Link href="/" className="ui-logo" aria-label="Nirvia home">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6l8-3z" />
            <path d="M9 12l2 2 4-4" />
          </svg>
          <span className="ui-logo-text">Nirvia</span>
        </Link>
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className="ui-tab"
            aria-current={active === t.key ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
        {wallet && <div className="ui-header-wallet">{wallet}</div>}
      </nav>
    </header>
  );
}
