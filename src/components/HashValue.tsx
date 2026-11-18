"use client";

import { useState } from "react";
import { shortHex } from "@/lib/format";

// Hash atau alamat disingkat, dengan tombol salin. Nilai penuh tetap ada di atribut title.
export function HashValue({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <span className="actions" style={{ gap: 6, alignItems: "center" }}>
      <span className="mono" title={value}>{label ? `${label} ` : ""}{shortHex(value)}</span>
      <button type="button" className="ui-btn ui-btn-ghost" style={{ minHeight: 32, padding: "4px 12px", fontSize: 15 }} onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
