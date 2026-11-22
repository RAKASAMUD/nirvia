import { describe, expect, test } from "vitest";
import { hexToBytes, keccak256, toHex, type Hex } from "viem";
import { generateBuyerKey, signPayload } from "@/lib/pq/sign";
import { attributesHashOf, buildCart, encodeCart } from "@/lib/mandate/encode";
import { checkOffer, type MandateView } from "@/lib/mandate/offer-check";

const MERCHANT = ("0x" + "e1".repeat(20)) as Hex;
const MANDATE_MSG = ("0x" + "12".repeat(40)) as Hex;
const k = generateBuyerKey();

function offer(over: Partial<Parameters<typeof buildCart>[0]> = {}) {
  const cart = buildCart({
    escrow: ("0x" + "5c".repeat(20)) as Hex, merchant: MERCHANT, intentHash: keccak256(MANDATE_MSG), total: "2000000", unitPrice: "2000000",
    qty: 1, attributesHash: attributesHashOf({ size: "M" }), shipBy: 1795000000, cartNonce: keccak256("0x02"), ...over,
  });
  const cartMsg = encodeCart(cart);
  return { cartMsg, cartSig: toHex(signPayload(k.secretKey, hexToBytes(cartMsg))), merchantPk: toHex(k.publicKey) };
}
const mandate: MandateView = { mandateMsg: MANDATE_MSG, allowlist: [MERCHANT], maxTotal: 3000000n, maxUnitPrice: 3000000n, quantity: 1 };

describe("checkOffer", () => {
  test("keranjang yang cocok dengan mandat: tanpa masalah", () => {
    const r = checkOffer(offer(), mandate);
    expect(r.sigOk).toBe(true);
    expect(r.problems).toEqual([]);
    expect(r.total).toBe(2000000n);
  });
  test("merchant di luar allowlist, total di atas plafon, mandat lain: dilaporkan", () => {
    expect(checkOffer(offer({ merchant: ("0x" + "ee".repeat(20)) as Hex }), mandate).problems).toHaveLength(1);
    expect(checkOffer(offer({ total: "9000000" }), mandate).problems.join()).toContain("above your cap");
    expect(checkOffer(offer({ intentHash: keccak256("0x99") }), mandate).problems.join()).toContain("different mandate");
  });
  test("tanda tangan benar tapi isi pesan tidak bisa dibaca: sigOk tetap true, tidak terverifikasi", () => {
    const junk = ("0x" + "ab".repeat(12)) as Hex;
    const o = { cartMsg: junk, cartSig: toHex(signPayload(k.secretKey, hexToBytes(junk))), merchantPk: toHex(k.publicKey) };
    const r = checkOffer(o, mandate);
    expect(r.sigOk).toBe(true);
    expect(r.problems).toEqual(["The cart message could not be read."]);
  });

  test("tanda tangan rusak: sigOk false", () => {
    const o = offer();
    expect(checkOffer({ ...o, cartSig: offer({ total: "1000000", unitPrice: "1000000" }).cartSig }, mandate).sigOk).toBe(false);
    expect(checkOffer({ cartMsg: "0x00", cartSig: "0x00", merchantPk: "0x00" }, null).sigOk).toBe(false);
  });
  test("tanpa mandat: hanya tanda tangan yang dicek", () => {
    expect(checkOffer(offer(), null)).toMatchObject({ sigOk: true, problems: [] });
  });
});
