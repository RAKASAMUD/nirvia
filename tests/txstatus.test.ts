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
  test("6 desimal, tanpa nol berlebih, angka besar tetap utuh", () => {
    expect(fmtFusd(100000000n)).toBe("100 fUSD");
    expect(fmtFusd(1500000n)).toBe("1,5 fUSD");
    expect(fmtFusd(123456789012345678n)).toBe("123.456.789.012,345678 fUSD");
    expect(fmtFusd(0n)).toBe("0 fUSD");
  });
});
