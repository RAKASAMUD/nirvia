import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost";

function classes(variant: ButtonVariant, className?: string) {
  return ["ui-btn", `ui-btn-${variant}`, className].filter(Boolean).join(" ");
}

function ArrowCircle() {
  return (
    <span className="ui-btn-arrow" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </span>
  );
}

// Primary = orange, label #220A01 (not white: contrast). Orange is only for the main action and warnings.
export function Button({
  variant = "primary",
  arrow = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; arrow?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={classes(variant, className)} {...rest}>
      {children}
      {arrow && <ArrowCircle />}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = "primary",
  arrow = false,
  className,
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  arrow?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={classes(variant, className)}>
      {children}
      {arrow && <ArrowCircle />}
    </Link>
  );
}
