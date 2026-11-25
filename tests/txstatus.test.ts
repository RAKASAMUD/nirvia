import { describe, expect, test } from "vitest";
import { txOutcome, fmtFusd } from "@/lib/chain/txstatus";

const hash = `0x${"ab".repeat(32)}` as const;
const fakeClient = (impl: () => Promise<unknown>) => ({ waitForTransactionReceipt: impl }) as never;

describe("txOutcome", () => {
  test("receipt sukses = ok", async () => {
    const c = fakeClient(async () => ({ status: "success" }));
    expect(await txOutcome(c, hash)).toEqual({ state: "ok", reason: "success: code 0, no failure event, receipt status 1" });
  });
  test("receipt revert = failed dengan alasan dari classifyTx", async () => {
    const c = fakeClient(async () => ({ status: "reverted" }));
    const r = await txOutcome(c, hash);
    expect(r.state).toBe("failed");
    expect(r.reason).toContain("execution status 0");
  });
  test("RPC error = failed, tidak pernah ok", async () => {
    const c = fakeClient(async () => { throw new Error("timeout"); });
    const r = await txOutcome(c, hash);
    expect(r.state).toBe("failed");
    expect(r.reason).toContain("timeout");
  });
});

describe("fmtFusd", () => {
  test("koma ribuan, titik desimal, 2 desimal, tanpa nol berlebih", () => {
    expect(fmtFusd(100000000n)).toBe("100 fUSD");
    expect(fmtFusd(1500000n)).toBe("1.5 fUSD");
    expect(fmtFusd(1234567890000n)).toBe("1,234,567.89 fUSD");
    expect(fmtFusd(0n)).toBe("0 fUSD");
  });

  test("dibulatkan wajar: 2.999999 menjadi 3, 2.994999 menjadi 2.99", () => {
    expect(fmtFusd(2999999n)).toBe("3 fUSD");
    expect(fmtFusd(2994999n)).toBe("2.99 fUSD");
    expect(fmtFusd(2995000n)).toBe("3 fUSD");
  });

  test("nilai kecil bukan nol tidak tampil sebagai 0", () => {
    expect(fmtFusd(1n)).toBe("<0.01 fUSD");
    expect(fmtFusd(-1500000n)).toBe("-1.5 fUSD");
  });
});
