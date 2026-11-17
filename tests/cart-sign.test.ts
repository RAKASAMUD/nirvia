import { describe, expect, test } from "vitest";
import { hexToBytes } from "viem";
import { pqVerify } from "@qorechain/qoresign";
import { generateBuyerKey, signPayload } from "@/lib/pq/sign";
import { buildCart, decodeCart, encodeCart, encodeShipClaim, decodeShipClaim, type Cart } from "@/lib/mandate/encode";

const ESCROW = ("0x" + "5c".repeat(20)) as `0x${string}`;
const MERCHANT = ("0x" + "e1".repeat(20)) as `0x${string}`;
const H = ("0x" + "aa".repeat(32)) as `0x${string}`;

const base = {
  escrow: ESCROW,
  chainId: 9800n,
  merchant: MERCHANT,
  intentHash: H,
  total: 2000000n,
  unitPrice: 2000000n,
  qty: 1,
  attributesHash: H,
  shipBy: 1794995000n,
  cartNonce: H,
};

describe("tanda tangan keranjang", () => {
  test("keranjang yang ditandatangani lolos verifikasi", () => {
    const k = generateBuyerKey();
    const bytes = hexToBytes(encodeCart(base as Cart));
    const sig = signPayload(k.secretKey, bytes);
    expect(pqVerify(k.publicKey, bytes, sig)).toBe(true);
  });

  test("keranjang diubah setelah ditandatangani = tanda tangan tidak cocok", () => {
    const k = generateBuyerKey();
    const signed = hexToBytes(encodeCart(base as Cart));
    const sig = signPayload(k.secretKey, signed);
    // Harga dinaikkan 1 unit sesudah tanda tangan.
    const tampered = hexToBytes(encodeCart({ ...base, total: 2000001n } as Cart));
    expect(pqVerify(k.publicKey, tampered, sig)).toBe(false);
  });
});

describe("encodeCart / decodeCart", () => {
  test("roundtrip", () => {
    expect(decodeCart(encodeCart(base as Cart))).toEqual(base);
  });

  test("buildCart mengisi chainId 9800", () => {
    const c = buildCart({ escrow: ESCROW, merchant: MERCHANT, intentHash: H, total: "2000000", unitPrice: "2000000", qty: 1, attributesHash: H, shipBy: 1794995000, cartNonce: H });
    expect(c.chainId).toBe(9800n);
    expect(c.total).toBe(2000000n);
  });
});

describe("encodeShipClaim", () => {
  test("roundtrip dengan string courier dan waybill", () => {
    const claim = { orderId: 5n, cartHash: H, courier: "JNE", waybill: "1234567890", shippedAt: 1794990000n };
    expect(decodeShipClaim(encodeShipClaim(claim))).toEqual(claim);
  });
});
