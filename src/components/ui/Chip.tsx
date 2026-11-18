import type { ReactNode } from "react";

export type ChipTone = "ok" | "neutral" | "warn" | "lime" | "dark";

// Status chip. Green text is set in the Jersey 10 face by CSS (secondary text rule).
export function Chip({ tone = "neutral", children }: { tone?: ChipTone; children: ReactNode }) {
  return <span className={`ui-chip ui-chip-${tone}`}>{children}</span>;
}
