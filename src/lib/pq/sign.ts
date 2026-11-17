import { pqKeyFromSeed, pqSign } from "@qorechain/qoresign";

// Kunci pembeli ML-DSA-87. Dibuat di browser. Kunci privat tidak pernah meninggalkan browser.
export type BuyerKey = { publicKey: Uint8Array; secretKey: Uint8Array };

export function generateBuyerKey(): BuyerKey {
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  const kp = pqKeyFromSeed(seed);
  return { publicKey: kp.publicKey, secretKey: kp.secretKey };
}

// Tanda tangan atas bytes payload (mandat, keranjang, klaim kirim) persis seperti yang diverifikasi kontrak (PqcCall.verify, bytes mentah).
export function signPayload(secretKey: Uint8Array, bytes: Uint8Array): Uint8Array {
  return pqSign(secretKey, bytes);
}

export const signMandate = signPayload;
