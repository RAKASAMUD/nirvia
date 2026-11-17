import { describe, expect, test } from "vitest";
import { MandateDraft } from "@/lib/mandate/schema";

// Field wajib dari US-1. Draf yang kehilangan salah satunya harus ditolak.
const valid = {
  chainId: 9800,
  maxTotal: "3000000",
  maxUnitPrice: "3000000",
  quantity: 1,
  merchantAllowlist: [],
  requiredAttributes: { size: "M" },
  deliverBy: 1795000000,
  expiry: 1794990000,
  nonce: "0x" + "ab".repeat(32),
};

describe("MandateDraft", () => {
  test("draf lengkap lolos", () => {
    expect(MandateDraft.safeParse(valid).success).toBe(true);
  });

  for (const field of ["chainId", "maxTotal", "maxUnitPrice", "quantity", "merchantAllowlist", "requiredAttributes", "deliverBy", "expiry", "nonce"]) {
    test(`field ${field} hilang = ditolak`, () => {
      const draft: Record<string, unknown> = { ...valid };
      delete draft[field];
      expect(MandateDraft.safeParse(draft).success).toBe(false);
    });
  }

  test("quantity 0 ditolak", () => {
    expect(MandateDraft.safeParse({ ...valid, quantity: 0 }).success).toBe(false);
  });

  test("alamat merchant tidak valid ditolak", () => {
    expect(MandateDraft.safeParse({ ...valid, merchantAllowlist: ["0x123"] }).success).toBe(false);
  });

  test("maxTotal negatif atau desimal ditolak (satuan dasar, string digit)", () => {
    expect(MandateDraft.safeParse({ ...valid, maxTotal: "-1" }).success).toBe(false);
    expect(MandateDraft.safeParse({ ...valid, maxTotal: "1.5" }).success).toBe(false);
  });

  test("chainId selain 9800 ditolak", () => {
    expect(MandateDraft.safeParse({ ...valid, chainId: 1 }).success).toBe(false);
  });
});
