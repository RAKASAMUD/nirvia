import { describe, expect, test } from "vitest";
import { parseFusdInput, shortHex, formatUnixLocal, encodeCartLink, decodeCartLink } from "@/lib/format";

describe("parseFusdInput (fUSD desimal -> satuan dasar)", () => {
  test("koma dan titik desimal diterima", () => {
    expect(parseFusdInput("12,5")).toBe(12500000n);
    expect(parseFusdInput("12.5")).toBe(12500000n);
    expect(parseFusdInput("100")).toBe(100000000n);
    expect(parseFusdInput("0,000001")).toBe(1n);
  });
  test("input tidak valid ditolak (null), tidak melempar", () => {
    expect(parseFusdInput("")).toBeNull();
    expect(parseFusdInput("abc")).toBeNull();
    expect(parseFusdInput("-1")).toBeNull();
    expect(parseFusdInput("0,0000001")).toBeNull();
  });
});

describe("shortHex", () => {
  test("hash panjang disingkat dengan awal dan akhir", () => {
    const h = "0x" + "ab".repeat(32);
    expect(shortHex(h)).toBe("0xabababab…abababab");
  });
  test("string pendek dikembalikan utuh", () => {
    expect(shortHex("0x12")).toBe("0x12");
  });
});

describe("formatUnixLocal", () => {
  test("unix detik jadi tanggal dan jam manusiawi, bukan angka mentah", () => {
    const s = formatUnixLocal(1795000000);
    expect(s).toMatch(/2026|2027/);
    expect(s).not.toBe("1795000000");
  });
});

describe("tautan keranjang", () => {
  test("encode lalu decode mengembalikan JSON yang sama", () => {
    const obj = { cartMsg: "0x" + "01".repeat(10), cartSig: "0x02", merchantPk: "0x03" };
    expect(decodeCartLink(encodeCartLink(obj))).toEqual(obj);
  });
  test("kode rusak = null, tidak melempar", () => {
    expect(decodeCartLink("%%%")).toBeNull();
  });
});
