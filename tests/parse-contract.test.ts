import { describe, expect, test } from "vitest";
import { parseText, selectCart } from "@/lib/agent/handlers";
import type { LlmClient } from "@/lib/agent/llm";
import type { CatalogEntry } from "@/lib/catalog/catalog";

// Kontrak B: model hanya memilih merchantId dan sku dari katalog, dan durasi relatif. Alamat, nonce, dan waktu dari server.
const ADDR_A = "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const catalog: CatalogEntry[] = [
  {
    id: "toko-a", merchant: ADDR_A as `0x${string}`, name: "Toko A",
    items: [
      { sku: "kaos-M", title: "Kaos M", price: "2000000", attributes: { size: "M", color: "putih" } },
      { sku: "kaos-L", title: "Kaos L", price: "2000000", attributes: { size: "L", color: "putih" } },
    ],
  },
];
const NOW = 1_800_000_000; // unix detik, tetap untuk tes

function fakeLlm(reply: string) {
  const prompts: string[] = [];
  const llm: LlmClient = { complete: async (p: string) => { prompts.push(p); return reply; } };
  return { llm, prompts };
}

describe("parseText kontrak B", () => {
  test("alamat dari registry, waktu dan nonce dari server", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1, requiredAttributes: { size: "M" }, deliverDays: 7, expiryHours: 24 }));
    const r = await parseText("beli kaos M", llm, { catalog, now: NOW });
    expect(r.http).toBe(200);
    const d = r.body.draft as Record<string, unknown>;
    expect(d.merchantAllowlist).toEqual([ADDR_A]);
    expect(d.deliverBy).toBe(NOW + 7 * 86400);
    expect(d.expiry).toBe(NOW + 24 * 3600);
    expect(d.nonce as string).toMatch(/^0x[0-9a-f]{64}$/);
  });

  test("alamat dan nonce dari model diabaikan", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", merchantAllowlist: ["0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"], nonce: "0x" + "ab".repeat(32), maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1, requiredAttributes: {}, deliverDays: 3, expiryHours: 2 }));
    const r = await parseText("x", llm, { catalog, now: NOW });
    const d = r.body.draft as Record<string, unknown>;
    expect(d.merchantAllowlist).toEqual([ADDR_A]);
    expect(d.nonce).not.toBe("0x" + "ab".repeat(32));
  });

  test("nonce berbeda tiap permintaan", async () => {
    const reply = JSON.stringify({ merchantId: "toko-a", maxTotal: "1", maxUnitPrice: "1", quantity: 1, requiredAttributes: {}, deliverDays: 1, expiryHours: 1 });
    const a = (await parseText("x", fakeLlm(reply).llm, { catalog, now: NOW })).body.draft as Record<string, unknown>;
    const b = (await parseText("x", fakeLlm(reply).llm, { catalog, now: NOW })).body.draft as Record<string, unknown>;
    expect(a.nonce).not.toBe(b.nonce);
  });

  test("merchantId di luar katalog ditolak", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-x", maxTotal: "1", maxUnitPrice: "1", quantity: 1, requiredAttributes: {}, deliverDays: 1, expiryHours: 1 }));
    const r = await parseText("x", llm, { catalog, now: NOW });
    expect(r.http).toBe(422);
    expect(JSON.stringify(r.body.issues)).toContain("merchantId");
  });

  test("tanggal hari ini masuk prompt sebagai konteks, dan alamat tidak dikirim ke model", async () => {
    const { llm, prompts } = fakeLlm(JSON.stringify({ merchantId: "toko-a", maxTotal: "1", maxUnitPrice: "1", quantity: 1, requiredAttributes: {}, deliverDays: 1, expiryHours: 1 }));
    await parseText("x", llm, { catalog, now: NOW });
    expect(prompts[0]).toContain(new Date(NOW * 1000).toISOString().slice(0, 10));
    expect(prompts[0]).not.toContain(ADDR_A);
  });

  test("nilai desimal tetap ditolak skema", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", maxTotal: 3.5, maxUnitPrice: "1", quantity: 1, requiredAttributes: {}, deliverDays: 1, expiryHours: 1 }));
    expect((await parseText("x", llm, { catalog, now: NOW })).http).toBe(422);
  });

  test("string bukan angka tetap ditolak skema", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", maxTotal: "tiga juta", maxUnitPrice: "1", quantity: 1, requiredAttributes: {}, deliverDays: 1, expiryHours: 1 }));
    expect((await parseText("x", llm, { catalog, now: NOW })).http).toBe(422);
  });

  test("angka JSON untuk jumlah dan string digit untuk durasi dinormalisasi", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", maxTotal: 3000000, maxUnitPrice: 3000000, quantity: "1", requiredAttributes: {}, deliverDays: "7", expiryHours: 24 }));
    const r = await parseText("x", llm, { catalog, now: NOW });
    expect(r.http).toBe(200);
    expect((r.body.draft as Record<string, unknown>).maxTotal).toBe("3000000");
  });
});

describe("selectCart kontrak B", () => {
  const mandate = {
    chainId: 9800, maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1,
    merchantAllowlist: [ADDR_A], requiredAttributes: { size: "M" },
    deliverBy: NOW + 7 * 86400, expiry: NOW + 86400, nonce: "0x" + "cd".repeat(32),
  };

  test("server mengisi alamat, harga, dan hash atribut dari katalog", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", sku: "kaos-M", reason: "ukuran M sesuai" }));
    const r = await selectCart({ mandate }, llm, { catalog });
    expect(r.http).toBe(200);
    const p = r.body.proposal as Record<string, unknown>;
    expect(p.merchant).toBe(ADDR_A);
    expect(p.unitPrice).toBe("2000000");
    expect(p.total).toBe("2000000");
    expect(p.qty).toBe(1);
    expect(p.attributesHash as string).toMatch(/^0x[0-9a-f]{64}$/);
  });

  test("item yang atributnya tidak sesuai mandat ditolak", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", sku: "kaos-L", reason: "x" }));
    const r = await selectCart({ mandate }, llm, { catalog });
    expect(r.http).toBe(422);
    expect(r.body.error).toBe("NO_MATCHING_ITEM");
  });

  test("sku di luar katalog ditolak", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-a", sku: "tidak-ada", reason: "x" }));
    const r = await selectCart({ mandate }, llm, { catalog });
    expect(r.http).toBe(422);
  });
});

// Bukti sisi agent untuk A2: merchant yang tidak aktif (tidak ada di katalog aktif) harus ditolak 422, bukan diterima.
describe("parseText: merchant tidak aktif ditolak", () => {
  test("model memilih merchantId yang tidak ada di katalog aktif = 422", async () => {
    const { llm } = fakeLlm(JSON.stringify({ merchantId: "toko-b", maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1, requiredAttributes: { size: "M" }, deliverDays: 7, expiryHours: 24 }));
    const r = await parseText("beli kaos M", llm, { catalog, now: NOW });
    expect(r.http).toBe(422);
    expect(r.body.error).toBe("DRAFT_INVALID");
    expect(JSON.stringify(r.body.issues)).toContain("tidak ada di katalog aktif");
    expect(r.body.draft).toBeUndefined();
  });
});
