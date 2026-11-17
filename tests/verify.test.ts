import { describe, expect, test } from "vitest";
import { hexToBytes } from "viem";
import { pqKeyFromSeed } from "@qorechain/qoresign";
import vector from "./fixtures/s2-vector.json";
import { verifyMessage } from "@/lib/pq/verify";

// Nama field di s2-vector.json: pubkeyHex, sigHex, msgHex (salinan dari spikes/S2, tidak diubah).
const other = pqKeyFromSeed(new Uint8Array(32).fill(7));

describe("verifyMessage (A9 klien)", () => {
  test("pesan asli valid", () => {
    expect(verifyMessage(vector.pubkeyHex, vector.sigHex, vector.msgHex)).toBe(true);
  });
  test("pesan diubah ditolak", () => {
    const tampered = new Uint8Array([...hexToBytes(vector.msgHex as `0x${string}`), 0]);
    expect(verifyMessage(vector.pubkeyHex, vector.sigHex, tampered)).toBe(false);
  });
  test("kunci salah ditolak", () => {
    expect(verifyMessage(other.publicKey, vector.sigHex, vector.msgHex)).toBe(false);
  });
  test("input rusak tidak melempar, hasilnya false", () => {
    expect(verifyMessage("0x1234", vector.sigHex, vector.msgHex)).toBe(false);
  });
});
