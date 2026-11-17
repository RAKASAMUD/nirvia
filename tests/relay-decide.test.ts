import { describe, expect, test } from "vitest";
import { decideOpenOrder, type OpenOrderInput } from "@/lib/relay/decide";

// Sukses hanya kalau SEMUA benar: code 0, outcome execution-ok, tanpa event gagal, order deterministik ada dan Open,
// buyer/merchant/total cocok dengan keranjang, dan saldo escrow naik tepat total. Selain itu gagal dengan alasan,
// atau pending kalau state belum terbaca. Tidak pernah ok hanya dari code.

const BUYER = "0x" + "b0".repeat(20);
const MERCHANT = "0x" + "e1".repeat(20);
const base = (): OpenOrderInput => ({
  tx: { code: 0, events: [], outcome: "execution-ok" },
  expected: { buyer: BUYER, merchant: MERCHANT, total: 2_000_000n },
  chain: {
    orderId: 7n,
    order: { buyer: BUYER, merchant: MERCHANT, total: 2_000_000n, state: 1 },
    escrowDelta: 2_000_000n,
  },
});

describe("decideOpenOrder", () => {
  test("semua benar = ok", () => {
    const r = decideOpenOrder(base());
    expect(r).toMatchObject({ status: "ok", orderId: "7" });
  });

  test("code bukan 0 = failed, alasan memuat code", () => {
    const i = base();
    i.tx = { code: 10, events: [], outcome: "tx-rejected" };
    const r = decideOpenOrder(i);
    expect(r.status).toBe("failed");
    expect(r.reason).toContain("10");
  });

  test("code 0 tapi outcome execution-failed = failed (A5)", () => {
    const i = base();
    i.tx = { code: 0, events: [], outcome: "execution-failed" };
    const r = decideOpenOrder(i);
    expect(r.status).toBe("failed");
    expect(r.reason).toContain("execution-failed");
  });

  test("code 0 dan outcome ok tapi ada event abstractaccount_execution_failed = failed", () => {
    const i = base();
    i.tx = { code: 0, events: ["abstractaccount_execution_failed"], outcome: "execution-ok" };
    expect(decideOpenOrder(i).status).toBe("failed");
  });

  test("state mismatch: buyer di order berbeda dari keranjang = failed", () => {
    const i = base();
    i.chain.order = { ...i.chain.order!, buyer: "0x" + "99".repeat(20) };
    const r = decideOpenOrder(i);
    expect(r.status).toBe("failed");
    expect(r.reason).toContain("buyer");
  });

  test("state mismatch: total order berbeda = failed", () => {
    const i = base();
    i.chain.order = { ...i.chain.order!, total: 1n };
    expect(decideOpenOrder(i).status).toBe("failed");
  });

  test("order tidak Open (state bukan 1) = failed", () => {
    const i = base();
    i.chain.order = { ...i.chain.order!, state: 3 };
    const r = decideOpenOrder(i);
    expect(r.status).toBe("failed");
    expect(r.reason).toContain("state");
  });

  test("saldo escrow tidak naik tepat total = failed", () => {
    const i = base();
    i.chain.escrowDelta = 1_000_000n;
    const r = decideOpenOrder(i);
    expect(r.status).toBe("failed");
    expect(r.reason).toContain("escrow");
  });

  test("orderId belum terbaca (0) = pending, bukan ok", () => {
    const i = base();
    i.chain.orderId = 0n;
    i.chain.order = null;
    expect(decideOpenOrder(i).status).toBe("pending");
  });

  test("orderId ada tetapi order belum terbaca = pending", () => {
    const i = base();
    i.chain.order = null;
    expect(decideOpenOrder(i).status).toBe("pending");
  });
});
