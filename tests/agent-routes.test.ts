import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as parse } from "@/app/api/agent/parse/route";
import { POST as select } from "@/app/api/agent/select/route";

// Route LLM diuji dengan provider palsu. Tidak ada panggilan jaringan ke LLM sungguhan (uji live ditunda, D14).
const validDraft = {
  chainId: 9800, maxTotal: "3000000", maxUnitPrice: "3000000", quantity: 1,
  merchantAllowlist: [], requiredAttributes: { size: "M" },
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
    const res = await select(req("/api/agent/select", { catalog: [], mandate: validDraft }));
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

  test("parse: keluaran JSON valid jadi draf, belum ditandatangani", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", JSON.stringify(validDraft));
    const res = await parse(req("/api/agent/parse", { text: "beli baju M max 3 fUSD" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.draft).toEqual(validDraft);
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

  test("select: hanya usulan, tanpa tanda tangan atau tx", async () => {
    vi.stubEnv("FAKE_LLM_REPLY", JSON.stringify({ merchant: "0x" + "11".repeat(20), total: "2000000", unitPrice: "2000000", qty: 1, attributesHash: "0x" + "22".repeat(32), shipBy: 1794995000, reason: "termurah" }));
    const res = await select(req("/api/agent/select", { catalog: [{ merchant: "0x" + "11".repeat(20), sku: "baju-M", price: "2000000" }], mandate: validDraft }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.proposal.merchant).toBe("0x" + "11".repeat(20));
    expect(body.signed).toBeUndefined();
    expect(body.txHash).toBeUndefined();
  });

  test("select: body tanpa mandate = 400", async () => {
    const res = await select(req("/api/agent/select", { catalog: [] }));
    expect(res.status).toBe(400);
  });
});
