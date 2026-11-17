import { pqVerify } from "@qorechain/qoresign";

// Verifikasi tanda tangan ML-DSA-87 atas pesan. Input: hex 0x atau byte. Tidak pernah melempar: input rusak = false.
type Bin = string | Uint8Array;

function toBytes(x: Bin): Uint8Array {
  if (x instanceof Uint8Array) return x;
  const s = x.startsWith("0x") ? x.slice(2) : x;
  if (!/^([0-9a-fA-F]{2})*$/.test(s)) throw new Error("bukan hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function verifyMessage(pubkey: Bin, sig: Bin, message: Bin): boolean {
  try {
    return pqVerify(toBytes(pubkey), toBytes(message), toBytes(sig)) === true;
  } catch {
    return false;
  }
}
