import { describe, expect, test } from "vitest";
import { parseText } from "@/lib/agent/handlers";

// Model live sering mengirim angka sebagai JSON number. Normalisasi hanya tipe yang tidak ambigu. Skema tetap menilai hasilnya.
const draftWithTypes = (over: Record<string, unknown>) => JSON.stringify({
  chainId: 9800,
  maxTotal: 3000000,
  maxUnitPrice: 3000000,
  quantity: "1",
  merchantAllowlist: ["0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"],
  requiredAttributes: { size: "M" },
  deliverBy: "1795000000",
  expiry: 1794990000,
  nonce: "0x" + "aa".repeat(32),
  ...over,
});
const llm = (raw: string) => ({ complete: async () => raw });

describe("parseText normalisasi tipe", () => {
  test("angka JSON untuk jumlah dan string untuk waktu diterima", async () => {
    const r = await parseText("tes", llm(draftWithTypes({})));
    expect(r.http).toBe(200);
    const d = r.body.draft as Record<string, unknown>;
    expect(d.maxTotal).toBe("3000000");
    expect(d.deliverBy).toBe(1795000000);
    expect(d.quantity).toBe(1);
  });
  test("nilai rusak tetap ditolak skema", async () => {
    const r = await parseText("tes", llm(draftWithTypes({ maxTotal: 3.5 })));
    expect(r.http).toBe(422);
  });
  test("string bukan angka tetap ditolak", async () => {
    const r = await parseText("tes", llm(draftWithTypes({ maxTotal: "tiga juta" })));
    expect(r.http).toBe(422);
  });
});
