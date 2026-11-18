import { describe, expect, test } from "vitest";
import { GET } from "@/app/api/tracking/route";

// D5 belum dijawab: route harus jujur mengembalikan unknown. Kontrak tidak membaca hasil ini (PRD US-5).
const req = (q: string) => new Request(`http://x/api/tracking${q}`);

describe("GET /api/tracking", () => {
  test("tanpa API kurir: status unknown dengan catatan", async () => {
    const res = await GET(req("?waybill=JNE123456"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "unknown", note: "not yet connected to a courier API" });
  });

  test("waybill kosong atau berisi karakter aneh ditolak", async () => {
    expect((await GET(req("?waybill="))).status).toBe(400);
    expect((await GET(req("?waybill=ab;rm -rf"))).status).toBe(400);
    expect((await GET(req(""))).status).toBe(400);
  });
});
