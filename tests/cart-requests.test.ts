import { beforeEach, describe, expect, test } from "vitest";
import { hexToBytes, keccak256, toHex, type Hex } from "viem";
import { generateBuyerKey, signPayload } from "@/lib/pq/sign";
import { attributesHashOf, buildCart, encodeCart } from "@/lib/mandate/encode";
import { createRequest, fulfil, getRequest, listPending, resetForTests } from "@/lib/cart-requests/store";

const MERCHANT = ("0x" + "e1".repeat(20)) as Hex;
const ESCROW = ("0x" + "5c".repeat(20)) as Hex;
const INTENT = ("0x" + "aa".repeat(32)) as Hex;
const ATTRS = { size: "M", color: "putih" };
const base = { merchant: MERCHANT, intentHash: INTENT, sku: "baju-kaos-M", qty: 1, total: "2000000", unitPrice: "2000000", attributes: ATTRS, shipBy: 1795000000 };

function signed(over: Partial<Parameters<typeof buildCart>[0]> = {}) {
  const k = generateBuyerKey();
  const cart = buildCart({
    escrow: ESCROW, merchant: MERCHANT, intentHash: INTENT, total: "2000000", unitPrice: "2000000", qty: 1,
    attributesHash: attributesHashOf(ATTRS), shipBy: 1795000000, cartNonce: keccak256("0x01"), ...over,
  });
  const cartMsg = encodeCart(cart);
  return { cartMsg, cartSig: toHex(signPayload(k.secretKey, hexToBytes(cartMsg))), merchantPk: toHex(k.publicKey) };
}

beforeEach(() => resetForTests());

describe("antrean permintaan keranjang", () => {
  test("membuat permintaan dan merchant melihatnya di antreannya saja", () => {
    const r = createRequest(base);
    expect(r.http).toBe(200);
    expect(listPending(MERCHANT)).toHaveLength(1);
    expect(listPending("0x" + "00".repeat(20))).toHaveLength(0);
  });

  test("input tidak valid ditolak", () => {
    expect(createRequest({ ...base, merchant: "bukan-alamat" }).http).toBe(400);
    expect(createRequest({ ...base, qty: 0 }).http).toBe(400);
    expect(createRequest({ ...base, extra: 1, total: "-5" }).http).toBe(400);
  });

  test("keranjang yang cocok dan bertanda tangan benar diterima", () => {
    const id = createRequest(base).body.id as string;
    expect(fulfil({ id, ...signed() }).http).toBe(200);
    expect(getRequest(id)?.status).toBe("signed");
    expect(listPending(MERCHANT)).toHaveLength(0);
    expect(fulfil({ id, ...signed() }).http).toBe(409);
  });

  test("keranjang dengan total, penerima, atau atribut lain ditolak", () => {
    const id = createRequest(base).body.id as string;
    expect(fulfil({ id, ...signed({ total: "9000000", unitPrice: "9000000" }) }).body.error).toBe("CART_MISMATCH");
    expect(fulfil({ id, ...signed({ merchant: ("0x" + "ee".repeat(20)) as Hex }) }).body.error).toBe("CART_MISMATCH");
    expect(fulfil({ id, ...signed({ attributesHash: attributesHashOf({ size: "L" }) }) }).body.error).toBe("CART_MISMATCH");
    expect(getRequest(id)?.status).toBe("pending");
  });

  test("tanda tangan rusak ditolak", () => {
    const id = createRequest(base).body.id as string;
    const s = signed();
    const other = signed();
    expect(fulfil({ id, cartMsg: s.cartMsg, cartSig: other.cartSig, merchantPk: s.merchantPk }).body.error).toBe("BAD_SIGNATURE");
  });

  test("permintaan tidak dikenal: 404", () => {
    expect(fulfil({ id: "0".repeat(32), ...signed() }).http).toBe(404);
  });
});
