import { describe, expect, test } from "vitest";
import { pqVerify } from "@qorechain/qoresign";
import { keccak256, toHex } from "viem";
import { generateBuyerKey, signMandate } from "@/lib/pq/sign";
import { attributesHashOf, buildMandate, decodeMandate, encodeMandate } from "@/lib/mandate/encode";

const ESCROW = ("0x" + "5c".repeat(20)) as `0x${string}`;
const BUYER = ("0x" + "b0".repeat(20)) as `0x${string}`;
const AGENT = ("0x" + "a6".repeat(20)) as `0x${string}`;
const H = ("0x" + "aa".repeat(32)) as `0x${string}`;

const draft = {
  chainId: 9800 as const,
  maxTotal: "3000000",
  maxUnitPrice: "3000000",
  quantity: 1,
  merchantAllowlist: [("0x" + "e1".repeat(20)) as `0x${string}`],
  requiredAttributes: { size: "M", color: "putih" },
  deliverBy: 1795000000,
  expiry: 1794990000,
  nonce: H,
};

describe("kunci dan tanda tangan ML-DSA-87", () => {
  test("ukuran kunci sesuai ML-DSA-87, dua kunci berbeda", () => {
    const a = generateBuyerKey();
    const b = generateBuyerKey();
    expect(a.publicKey.length).toBe(2592);
    expect(a.secretKey.length).toBe(4896);
    expect(toHex(a.publicKey)).not.toBe(toHex(b.publicKey));
  });

  test("tanda tangan lolos verifikasi untuk bytes yang sama, gagal kalau bytes diubah", () => {
    const k = generateBuyerKey();
    const msg = new Uint8Array([1, 2, 3, 4, 5]);
    const sig = signMandate(k.secretKey, msg);
    expect(sig.length).toBe(4627);
    expect(pqVerify(k.publicKey, msg, sig)).toBe(true);
    expect(pqVerify(k.publicKey, new Uint8Array([1, 2, 3, 4, 6]), sig)).toBe(false);
  });
});

describe("encodeMandate / decodeMandate", () => {
  test("roundtrip: decode(encode(m)) = m", () => {
    const pk = generateBuyerKey().publicKey;
    const m = buildMandate(draft, { escrow: ESCROW, buyer: BUYER, agent: AGENT, buyerPk: pk });
    const back = decodeMandate(encodeMandate(m));
    expect(back).toEqual(m);
  });
});

describe("buildMandate", () => {
  test("buyerKeyHash = keccak256(buyerPk), chainId 9800, attributesHash dari requiredAttributes", () => {
    const pk = generateBuyerKey().publicKey;
    const m = buildMandate(draft, { escrow: ESCROW, buyer: BUYER, agent: AGENT, buyerPk: pk });
    expect(m.buyerKeyHash).toBe(keccak256(toHex(pk)));
    expect(m.chainId).toBe(9800n);
    expect(m.maxTotal).toBe(3000000n);
    expect(m.attributesHash).toBe(attributesHashOf(draft.requiredAttributes));
  });
});

describe("attributesHashOf", () => {
  test("tidak bergantung urutan kunci, berubah kalau nilai berubah", () => {
    expect(attributesHashOf({ size: "M", color: "putih" })).toBe(attributesHashOf({ color: "putih", size: "M" }));
    expect(attributesHashOf({ size: "M" })).not.toBe(attributesHashOf({ size: "L" }));
  });
});
