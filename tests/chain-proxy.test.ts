import { afterEach, describe, expect, test, vi } from "vitest";
import { GET as rest } from "@/app/api/chain/rest/route";
import { POST as broadcast } from "@/app/api/chain/broadcast/route";

// Proksi REST dan broadcast untuk jalur burner di browser. Hanya path yang diizinkan. Tidak ada kunci di sini.
const ADDR = "qor1jmk2x2j8csx9j0skxr5yngpws6cjqagre3dya8";
afterEach(() => { vi.unstubAllGlobals(); });

describe("GET /api/chain/rest", () => {
  test("path di luar allowlist ditolak tanpa panggilan jaringan", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await rest(new Request(`http://x/api/chain/rest?path=/cosmos/staking/v1beta1/validators`))).status).toBe(400);
    expect((await rest(new Request(`http://x/api/chain/rest?path=/cosmos/auth/v1beta1/accounts/${ADDR}/../../x`))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
  test("status akun PQC (dipakai untuk cek pendaftaran kunci) diizinkan", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ found: true }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const res = await rest(new Request(`http://x/api/chain/rest?path=/qorechain/pqc/v1/account/${ADDR}`));
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
  });
  test("path yang diizinkan diteruskan ke REST dan isinya dikembalikan", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ account: { sequence: "3" } }), { status: 200 })));
    const res = await rest(new Request(`http://x/api/chain/rest?path=/cosmos/auth/v1beta1/accounts/${ADDR}`));
    expect(res.status).toBe(200);
    expect((await res.json()).account.sequence).toBe("3");
  });
});

describe("POST /api/chain/broadcast", () => {
  const req = (body: unknown) => new Request("http://x/api/chain/broadcast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  test("base64 tidak valid = 400", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await broadcast(req({ tx: "%%%" }))).status).toBe(400);
    expect((await broadcast(req({}))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
  test("tx valid diteruskan sebagai broadcast_tx_sync dan hasilnya dikembalikan", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ result: { code: 0, hash: "ABC", log: "" } }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const res = await broadcast(req({ tx: Buffer.from("txbytes").toString("base64") }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: 0, hash: "ABC", log: "" });
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.method).toBe("broadcast_tx_sync");
  });
});
