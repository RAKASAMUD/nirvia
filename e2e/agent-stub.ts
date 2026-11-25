import type { Page } from "@playwright/test";
import { keccak256, stringToHex } from "viem";

// Stub LLM di sisi jaringan: /api/agent/parse, /api/agent/select, dan /api/agent/chat dibalas tetap.
// Tes ini menguji UI dan alur chat, bukan kualitas model. Route server lain tetap nyata (keranjang, relay, chain).
export const CATALOG_MERCHANT = "0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8";
const SHIP_BY = 1799000000;
const ATTRS = { size: "M", color: "putih" };

// Sama dengan attributesHashOf di src/lib/mandate/encode.ts: keccak256 dari JSON kanonis pasangan terurut.
// Escrow menuntut hash keranjang sama dengan hash mandat, jadi yang di-hash adalah atribut yang diminta mandat (size), bukan semua atribut produk.
const REQUIRED = { size: "M" };
const canonical = JSON.stringify(Object.keys(REQUIRED).sort().map((k) => [k, REQUIRED[k as keyof typeof REQUIRED]]));
export const ATTRS_HASH = keccak256(stringToHex(canonical));

export const DRAFT = {
  chainId: 9800,
  maxTotal: "3000000",
  maxUnitPrice: "3000000",
  quantity: 1,
  merchantAllowlist: [CATALOG_MERCHANT],
  requiredAttributes: REQUIRED,
  deliverBy: SHIP_BY,
  expiry: 1800000000,
  nonce: "0x" + "cd".repeat(32),
};

export const PROPOSAL = {
  merchant: CATALOG_MERCHANT,
  total: "2000000",
  unitPrice: "2000000",
  qty: 1,
  attributesHash: ATTRS_HASH,
  shipBy: SHIP_BY,
  reason: "Ukuran M sesuai mandat, harga di bawah plafon.",
  sku: "baju-kaos-M",
  title: "Kaos katun ukuran M",
  attributes: ATTRS,
  merchantName: "Test store",
};

export type AgentStub = { chatCalls: () => number; parseCalls: () => number };

// chat: "answer" membalas teks; "busy" membalas 503 LLM_BUSY seperti saat penyedia penuh.
export async function stubAgent(page: Page, opts: { chat?: "answer" | "busy"; draft?: object } = {}): Promise<AgentStub> {
  let chat = 0;
  let parse = 0;
  await page.route("**/api/agent/parse", (route) => {
    parse++;
    return route.fulfill({ json: { draft: opts.draft ?? DRAFT } });
  });
  await page.route("**/api/agent/select", (route) => route.fulfill({ json: { proposal: PROPOSAL } }));
  await page.route("**/api/agent/chat", (route) => {
    chat++;
    if (opts.chat === "busy") return route.fulfill({ status: 503, json: { error: "LLM_BUSY" } });
    return route.fulfill({ json: { answer: "Itu tidak ada di daftar fakta. Kontrak yang memutus, dan saya tidak bisa menandatangani atau membayar." } });
  });
  return { chatCalls: () => chat, parseCalls: () => parse };
}
