import { describe, expect, test } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { createBurnerRecord, deriveBurner, restPathOf } from "@/lib/chain/burner";

describe("wallet burner", () => {
  test("rekaman acak: kunci EVM dan seed 32 byte, dan tiap pembuatan berbeda", () => {
    const a = createBurnerRecord();
    const b = createBurnerRecord();
    expect(a.evmPk).toMatch(/^0x[0-9a-f]{64}$/);
    expect(a.pqcSeed).toMatch(/^0x[0-9a-f]{64}$/);
    expect(a.evmPk).not.toBe(b.evmPk);
  });

  test("turunan deterministik: alamat EVM sama dengan viem, alamat qor1, kunci ML-DSA 2592 byte", async () => {
    const rec = createBurnerRecord();
    const d = await deriveBurner(rec);
    expect(d.evm.toLowerCase()).toBe(privateKeyToAccount(rec.evmPk).address.toLowerCase());
    expect(d.cosmos.startsWith("qor1")).toBe(true);
    expect(d.pqc.publicKey.length).toBe(2592);
    const again = await deriveBurner(rec);
    expect(again.cosmos).toBe(d.cosmos);
  }, 60000);

  test("URL REST dipetakan ke path proksi; URL lain ditolak", () => {
    expect(restPathOf("https://api-testnet.qore.host/cosmos/auth/v1beta1/accounts/qor1abc")).toBe("/cosmos/auth/v1beta1/accounts/qor1abc");
    expect(restPathOf("https://evil.example/cosmos/x")).toBeNull();
  });
});
