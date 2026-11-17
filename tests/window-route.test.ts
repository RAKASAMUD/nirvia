import { afterEach, describe, expect, test, vi } from "vitest";
import { GET } from "@/app/api/chain/window/route";

// Status EVM window pembeli lewat route server (REST tidak mengirim CORS header, jadi tidak bisa dipanggil langsung dari browser).
const QOR = "qor1jmk2x2j8csx9j0skxr5yngpws6cjqagre3dya8";
const req = (q: string) => new Request(`http://localhost/api/chain/window${q}`);

describe("GET /api/chain/window", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  test("alamat tidak valid = 400, tanpa panggilan jaringan", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await GET(req("?addr=0x123"))).status).toBe(400);
    expect((await GET(req(""))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  test("window hidup: meneruskan field ringkas dari REST", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ found: true, live: true, expiry_height: "10262594", remaining_blocks: "5", remaining_txs: "53", remaining_value: "48814689" }), { status: 200 })));
    const res = await GET(req(`?addr=${QOR}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ live: true, expiryHeight: "10262594", remainingBlocks: "5", remainingTxs: "53", remainingValue: "48814689" });
  });

  test("REST gagal = 502, bukan dianggap live", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network"); }));
    const res = await GET(req(`?addr=${QOR}`));
    expect(res.status).toBe(502);
    expect((await res.json()).live).toBeUndefined();
  });
});
