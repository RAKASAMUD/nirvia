import { z } from "zod";
import { keccak256, type Hex } from "viem";
import { attributesHashOf, decodeCart } from "@/lib/mandate/encode";
import { verifyMessage } from "@/lib/pq/verify";

// Antrean permintaan keranjang: buyer minta, merchant menandatangani sendiri. Isinya HANYA data publik
// (alamat, hash, SKU, jumlah, atribut, tanda tangan publik). Tidak ada kunci, tidak ada rahasia.
// Disimpan di memori proses server (globalThis). Hilang saat server restart; tidak dibagi antar instance.
// Antrean hanya perantara: keranjang tetap diverifikasi buyer di browser dan diputus kontrak.

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const digits = z.string().regex(/^\d{1,30}$/);
const hex = (max: number) => z.string().regex(/^0x([0-9a-fA-F]{2})+$/).max(max);

export const CreateRequest = z.object({
  merchant: address,
  intentHash: bytes32,
  sku: z.string().min(1).max(64),
  title: z.string().max(120).optional(),
  qty: z.number().int().min(1).max(9999),
  total: digits,
  unitPrice: digits,
  attributes: z.record(z.string().max(32), z.string().max(64)).refine((o) => Object.keys(o).length <= 8),
  shipBy: z.number().int().positive(),
});
export type CreateRequest = z.infer<typeof CreateRequest>;

export const FulfilRequest = z.object({
  id: z.string().regex(/^[0-9a-f]{32}$/),
  cartMsg: hex(4000),
  cartSig: hex(12000),
  merchantPk: hex(12000),
});

export type SignedCart = { cartMsg: Hex; cartSig: Hex; merchantPk: Hex };
export type CartRequest = CreateRequest & { id: string; createdAt: number; status: "pending" | "signed"; cart?: SignedCart };

const MAX_ENTRIES = 200;
const MAX_PENDING_PER_MERCHANT = 20;
const TTL_MS = 24 * 3600 * 1000;

type Db = { items: Map<string, CartRequest> };
const g = globalThis as unknown as { __nirviaCartRequests?: Db };
function db(): Db {
  return (g.__nirviaCartRequests ??= { items: new Map() });
}

function sweep(now: number) {
  const { items } = db();
  for (const [id, r] of items) if (now - r.createdAt > TTL_MS) items.delete(id);
  while (items.size > MAX_ENTRIES) {
    const oldest = items.keys().next().value;
    if (oldest === undefined) break;
    items.delete(oldest);
  }
}

function newId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function createRequest(input: unknown, now = Date.now()): { http: number; body: Record<string, unknown> } {
  const p = CreateRequest.safeParse(input);
  if (!p.success) return { http: 400, body: { error: "BAD_REQUEST" } };
  sweep(now);
  const merchant = p.data.merchant.toLowerCase();
  const pending = [...db().items.values()].filter((r) => r.merchant.toLowerCase() === merchant && r.status === "pending").length;
  if (pending >= MAX_PENDING_PER_MERCHANT) return { http: 429, body: { error: "TOO_MANY_PENDING" } };
  const id = newId();
  db().items.set(id, { ...p.data, id, createdAt: now, status: "pending" });
  return { http: 200, body: { id } };
}

export function getRequest(id: string): CartRequest | null {
  return db().items.get(id) ?? null;
}

export function listPending(merchant: string, now = Date.now()): CartRequest[] {
  sweep(now);
  const m = merchant.toLowerCase();
  return [...db().items.values()].filter((r) => r.merchant.toLowerCase() === m && r.status === "pending");
}

// Merchant menyerahkan keranjang bertanda tangan. Server memeriksa bentuk dasarnya supaya antrean tidak berisi sampah.
// Pemeriksaan sungguhan tetap di buyer (browser) dan kontrak.
export function fulfil(input: unknown): { http: number; body: Record<string, unknown> } {
  const p = FulfilRequest.safeParse(input);
  if (!p.success) return { http: 400, body: { error: "BAD_REQUEST" } };
  const r = getRequest(p.data.id);
  if (!r) return { http: 404, body: { error: "NOT_FOUND" } };
  if (r.status === "signed") return { http: 409, body: { error: "ALREADY_SIGNED" } };
  let cart;
  try {
    cart = decodeCart(p.data.cartMsg as Hex);
  } catch {
    return { http: 422, body: { error: "CART_INVALID" } };
  }
  const ok =
    cart.merchant === r.merchant.toLowerCase() &&
    cart.intentHash.toLowerCase() === r.intentHash.toLowerCase() &&
    cart.total.toString() === r.total &&
    cart.qty === r.qty &&
    cart.attributesHash.toLowerCase() === attributesHashOf(r.attributes).toLowerCase();
  if (!ok) return { http: 422, body: { error: "CART_MISMATCH" } };
  if (!verifyMessage(p.data.merchantPk, p.data.cartSig, p.data.cartMsg)) return { http: 422, body: { error: "BAD_SIGNATURE" } };
  r.status = "signed";
  r.cart = { cartMsg: p.data.cartMsg as Hex, cartSig: p.data.cartSig as Hex, merchantPk: p.data.merchantPk as Hex };
  return { http: 200, body: { ok: true } };
}

// Hash intent = keccak256(mandateMsg). Dipakai juga oleh klien.
export function intentHashOf(mandateMsg: Hex): Hex {
  return keccak256(mandateMsg);
}

export function resetForTests() {
  db().items.clear();
}
