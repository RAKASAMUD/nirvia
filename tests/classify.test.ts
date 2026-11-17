import { describe, expect, test } from "vitest";
import { classifyTx } from "@/lib/relay/classify";

// Aturan: code 0 tidak cukup. Sukses hanya kalau code 0, tanpa event abstractaccount_execution_failed,
// dan receipt EVM status 1 (temuan S3 dan Task 10: code 0 bisa tetap gagal).
describe("classifyTx", () => {
  test("code 0 tanpa event gagal dan receipt sukses = ok", () => {
    expect(classifyTx({ code: 0, events: [], receiptStatus: 1 }).ok).toBe(true);
  });

  test("code 0 tapi ada event gagal = tidak ok (S3)", () => {
    const r = classifyTx({ code: 0, events: ["abstractaccount_execution_failed"], receiptStatus: 1 });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("abstractaccount_execution_failed");
  });

  test("receipt gagal = tidak ok", () => {
    expect(classifyTx({ code: 0, events: [], receiptStatus: 0 }).ok).toBe(false);
  });

  test("code bukan 0 = tidak ok, alasan memuat kode", () => {
    const r = classifyTx({ code: 10, events: [], receiptStatus: undefined });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("10");
  });

  test("receipt belum ada (undefined) pada code 0 = tidak ok, tidak dianggap sukses", () => {
    expect(classifyTx({ code: 0, events: [], receiptStatus: undefined }).ok).toBe(false);
  });
});
