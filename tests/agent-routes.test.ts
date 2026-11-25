import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as parse } from "@/app/api/agent/parse/route";
import { POST as select } from "@/app/api/agent/select/route";
import { attributesHashOf } from "@/lib/mandate/encode";

// Route LLM diuji dengan provider palsu dan katalog tetap. Tanpa jaringan ke chain (modul server di-mock).
const ADDR_A = "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
vi.mock("@/lib/catalog/active-server", () => ({
  currentCatalog: async () => ({
    ok: true,
    catalog: [{
      id: "toko-a", merchant: "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1", name: "Toko A",
      items: [
        { sku: "kaos-M", title: "Kaos M", price: "2000000", attributes: { size: "M", color: "putih" } },
        { sku: "kaos-L", title: "Kaos L", price: "2000000", attributes: { size: "L", color: "putih" } },
      ],
    }],
  }),
}));

const validDraft = {
  chainId: 9800, maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1,
  merchantAllowlist: [ADDR_A], requiredAttributes: { size: "M" },
  deliverBy: 1795000000, expiry: 1794990000, nonce: "0x" + "ab".repeat(32),
};

function req(path: string, body: unknown) {
  return new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("LLM tidak tersedia (LLM_PROVIDER=none)", () => {
  beforeEach(() => { vi.stubEnv("LLM_PROVIDER", "none"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  test("parse: 503 LLM_UNAVAILABLE", async () => {
    const res = await parse(req("/api/agent/parse", { text: "beli baju M" }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("LLM_UNAVAILABLE");
  });

  test("select: 503 LLM_UNAVAILABLE dan tidak ada tx", async () => {
    const res = await select(req("/api/agent/select", { mandate: validDraft }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("LLM_UNAVAILABLE");
  });

  test("LLM_PROVIDER kosong juga dianggap tidak tersedia", async () => {
    vi.stubEnv("LLM_PROVIDER", "");
    const res = await parse(req("/api/agent/parse", { text: "x" }));
    expect(res.status).toBe(503);
  });
});

describe("dengan provider palsu (LLM_PROVIDER=fake)", () => {
  beforeEach(() => { vi.stubEnv("LLM_PROVIDER", "fake"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  test("parse: pilihan merchant dari katalog jadi draf, alamat dari server, belum ditandatangani", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", JSON.stringify({ merchantId: "toko-a", maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1, requiredAttributes: { size: "M" }, deliverDays: 7, expiryHours: 24 }));
    const res = await parse(req("/api/agent/parse", { text: "beli baju M max 3 fUSD" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.draft.merchantAllowlist).toEqual([ADDR_A]);
    expect(body.draft.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(body.signed).toBeUndefined();
  });

  test("parse: keluaran LLM tidak valid = 422, tidak diteruskan", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", JSON.stringify({ maxTotal: "1" }));
    const res = await parse(req("/api/agent/parse", { text: "x" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("DRAFT_INVALID");
  });

  test("parse: teks bukan JSON = 422", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", "maaf, saya tidak mengerti");
    const res = await parse(req("/api/agent/parse", { text: "x" }));
    expect(res.status).toBe(422);
  });

  test("select: hanya usulan, alamat dari katalog server, tanpa tanda tangan atau tx", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", JSON.stringify({ merchantId: "toko-a", sku: "kaos-M", reason: "termurah" }));
    const res = await select(req("/api/agent/select", { mandate: validDraft }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.proposal.merchant).toBe(ADDR_A);
    expect(body.signed).toBeUndefined();
    expect(body.txHash).toBeUndefined();
  });

  test("select: attributesHash usulan = hash atribut mandat, bukan hash semua atribut produk (kontrak menuntut sama persis)", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", JSON.stringify({ merchantId: "toko-a", sku: "kaos-M", reason: "termurah" }));
    const res = await select(req("/api/agent/select", { mandate: validDraft }));
    const { proposal } = await res.json();
    // Produk punya size dan color, mandat hanya meminta size. Escrow membandingkan hash keranjang dengan hash mandat.
    expect(proposal.attributesHash).toBe(attributesHashOf(validDraft.requiredAttributes));
  });

  test("select: body tanpa mandate = 400", async () => {
    const res = await select(req("/api/agent/select", { catalog: [] }));
    expect(res.status).toBe(400);
  });
});
