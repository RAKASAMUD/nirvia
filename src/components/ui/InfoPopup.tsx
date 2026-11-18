"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

// Secondary info: an ⓘ button that opens a small popup. Closes on outside click or Escape.
export function InfoPopup({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span className="ui-info" ref={ref}>
      <button
        type="button"
        className="ui-info-btn"
        aria-label={label}
        aria-expanded={open}
        aria-controls={popId}
        onClick={() => setOpen((o) => !o)}
      >
        i
      </button>
      {open && (
        <span id={popId} role="note" className="ui-info-pop">
          {children}
        </span>
      )}
    </span>
  );
}
