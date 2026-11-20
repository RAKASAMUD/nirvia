import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { filterActiveMerchants } from "@/lib/chain/registry";

// Merchant A aktif, B tidak. Hanya A yang boleh muncul di katalog.
const A = ("0x" + "a1".repeat(20)) as `0x${string}`;
const B = ("0x" + "b2".repeat(20)) as `0x${string}`;

describe("filterActiveMerchants", () => {
  test("hanya merchant yang isActive = true yang lolos", async () => {
    const isActive = vi.fn(async (who: `0x${string}`) => who === A);
    const out = await filterActiveMerchants([A, B], isActive);
    expect(out).toEqual([A]);
  });

  test("gagal baca = dianggap tidak aktif (fail closed)", async () => {
    const isActive = vi.fn(async (who: `0x${string}`) => {
      if (who === B) throw new Error("RPC mati");
      return true;
    });
    expect(await filterActiveMerchants([A, B], isActive)).toEqual([A]);
  });

  test("tanpa merchant = daftar kosong", async () => {
    expect(await filterActiveMerchants([], async () => true)).toEqual([]);
  });
});

// Route GET /api/catalog: menggabungkan data katalog dengan status registry.
vi.mock("@/lib/chain/server", () => ({
  evmClient: {
    // Merchant aktif di data/catalog/merchants.json (toko-a, MERCHANT2 aktif di registry).
    readContract: vi.fn(async ({ args }: { args: [`0x${string}`] }) => args[0].toLowerCase() === "0xeffe2a5be1aaf5e19358d989c2adfd6b6eb38fd8"),
  },
}));

describe("GET /api/catalog", () => {
  beforeEach(() => { vi.stubEnv("NEXT_PUBLIC_REGISTRY", "0x" + "11".repeat(20)); });
  afterEach(() => { vi.unstubAllEnvs(); });

  test("respons hanya memuat merchant aktif, merchant tidak aktif tidak pernah muncul", async () => {
    const { GET } = await import("@/app/api/catalog/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    const merchants = body.merchants.map((m: { merchant: string }) => m.merchant.toLowerCase());
    expect(merchants).toContain("0xeffe2a5be1aaf5e19358d989c2adfd6b6eb38fd8");
    expect(merchants).not.toContain(B);
  });

  test("registry belum dikonfigurasi = 503, tanpa daftar", async () => {
    vi.stubEnv("NEXT_PUBLIC_REGISTRY", "");
    const { GET } = await import("@/app/api/catalog/route");
    const res = await GET();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("REGISTRY_NOT_CONFIGURED");
  });
});
