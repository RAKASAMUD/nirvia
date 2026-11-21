import { describe, expect, it } from "vitest";
import { merchantGate, regStatus, CHAIN_OK, DEMO_MERCHANT } from "@/lib/merchant/gate";

const ACCOUNT = "0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8";
const MIN = 100_000_000n;
const PUBKEY = "0x" + "ab".repeat(2592);

describe("regStatus: membaca Registry", () => {
  it("belum terdaftar: tanpa bond dan tanpa pubkey", () => {
    const r = regStatus({ active: false, bond: 0n, minBond: MIN, pubkey: "0x" });
    expect(r.registered).toBe(false);
    expect(r.suspended).toBe(false);
  });

  it("aktif: terdaftar, bond cukup, tidak suspended", () => {
    const r = regStatus({ active: true, bond: MIN, minBond: MIN, pubkey: PUBKEY });
    expect(r).toMatchObject({ registered: true, active: true, suspended: false });
  });

  it("terdaftar tapi tidak aktif: suspended", () => {
    const r = regStatus({ active: false, bond: 40_000_000n, minBond: MIN, pubkey: PUBKEY });
    expect(r).toMatchObject({ registered: true, suspended: true, active: false, bond: 40_000_000n });
  });
});

describe("merchantGate: keputusan gerbang dashboard", () => {
  const active = regStatus({ active: true, bond: MIN, minBond: MIN, pubkey: PUBKEY });
  const fresh = regStatus({ active: false, bond: 0n, minBond: MIN, pubkey: "0x" });
  const suspended = regStatus({ active: false, bond: 40_000_000n, minBond: MIN, pubkey: PUBKEY });

  it("locked: tanpa wallet", () => {
    expect(merchantGate({ account: null, chainOk: true, reg: active })).toBe("locked");
  });

  it("locked: wallet tersambung tapi chain salah", () => {
    expect(merchantGate({ account: ACCOUNT, chainOk: false, reg: active })).toBe("locked");
  });

  it("loading dan error saat registry belum dibaca atau gagal dibaca", () => {
    expect(merchantGate({ account: ACCOUNT, chainOk: true, reg: "loading" })).toBe("loading");
    expect(merchantGate({ account: ACCOUNT, chainOk: true, reg: "error" })).toBe("error");
  });

  it("register: wallet belum terdaftar", () => {
    expect(merchantGate({ account: ACCOUNT, chainOk: true, reg: fresh })).toBe("register");
  });

  it("suspended: terdaftar tapi tidak aktif", () => {
    expect(merchantGate({ account: ACCOUNT, chainOk: true, reg: suspended })).toBe("suspended");
  });

  it("open: merchant aktif", () => {
    expect(merchantGate({ account: ACCOUNT, chainOk: true, reg: active })).toBe("open");
  });

  it("guest: tanpa wallet tapi mode tamu aktif, tetap dibuka read only", () => {
    expect(merchantGate({ account: null, chainOk: false, guest: true, reg: active })).toBe("open");
    expect(merchantGate({ account: null, chainOk: false, guest: true, reg: suspended })).toBe("suspended");
    expect(merchantGate({ account: null, chainOk: false, guest: true, reg: fresh })).toBe("register");
    expect(merchantGate({ account: null, chainOk: false, guest: true, reg: "error" })).toBe("error");
  });

  it("guest tidak berlaku kalau wallet tersambung di chain salah", () => {
    expect(merchantGate({ account: ACCOUNT, chainOk: false, guest: true, reg: active })).toBe("locked");
  });

  it("alamat demo guest adalah MERCHANT2", () => {
    expect(DEMO_MERCHANT).toBe("0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8");
  });

  it("chain id yang diakui hanya 9800 (0x2648)", () => {
    expect(CHAIN_OK("0x2648")).toBe(true);
    expect(CHAIN_OK("0x1")).toBe(false);
    expect(CHAIN_OK(null)).toBe(false);
  });
});
