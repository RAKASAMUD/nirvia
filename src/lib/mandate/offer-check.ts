import { keccak256, type Hex } from "viem";
import { decodeCart } from "@/lib/mandate/encode";
import { verifyMessage } from "@/lib/pq/verify";

// Cek penawaran merchant di browser sebelum tombol Accept aktif. Ini bantuan UX: kontrak tetap yang memutus.
export type Offer = { cartMsg: Hex; cartSig: Hex; merchantPk: Hex };
export type MandateView = { mandateMsg: Hex; allowlist: string[]; maxTotal: bigint; maxUnitPrice: bigint; quantity: number };
export type OfferCheck = {
  sigOk: boolean; // tanda tangan ML-DSA-87 cocok dengan pesan
  problems: string[]; // alasan keranjang tidak cocok dengan mandat (kosong = cocok, atau mandat belum ada)
  total?: bigint;
  qty?: number;
  merchant?: string;
  shipBy?: bigint;
  unitPrice?: bigint;
  attributesHash?: Hex;
};

export function checkOffer(o: Offer, m: MandateView | null): OfferCheck {
  const sigOk = verifyMessage(o.merchantPk, o.cartSig, o.cartMsg);
  if (!sigOk) return { sigOk, problems: [] };
  let cart;
  try {
    cart = decodeCart(o.cartMsg);
  } catch {
    // Tanda tangan sudah cocok; yang gagal adalah isi pesan. Jangan dilaporkan sebagai tanda tangan salah.
    return { sigOk: true, problems: ["The cart message could not be read."] };
  }
  const problems: string[] = [];
  if (m) {
    if (!m.allowlist.some((a) => a.toLowerCase() === cart.merchant)) problems.push("The merchant in this cart is not in your mandate.");
    if (cart.intentHash.toLowerCase() !== keccak256(m.mandateMsg).toLowerCase()) problems.push("This cart was made for a different mandate.");
    if (cart.total > m.maxTotal) problems.push("The cart total is above your cap.");
    if (cart.unitPrice > m.maxUnitPrice) problems.push("The unit price is above your cap.");
    if (cart.qty !== m.quantity) problems.push("The quantity differs from your mandate.");
  }
  return { sigOk, problems, total: cart.total, qty: cart.qty, merchant: cart.merchant, shipBy: cart.shipBy, unitPrice: cart.unitPrice, attributesHash: cart.attributesHash };
}
