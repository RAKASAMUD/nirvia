import { z } from "zod";

// Draf mandat dari LLM. Belum ditandatangani. Nilai uang dalam satuan dasar fUSD (6 desimal), string digit.
const digits = z.string().regex(/^\d+$/, "harus bilangan bulat non-negatif dalam string");
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "alamat tidak valid");
const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "harus 32 byte hex");

export const MandateDraft = z.object({
  chainId: z.literal(9800),
  maxTotal: digits,
  maxUnitPrice: digits,
  quantity: z.number().int().positive(),
  merchantAllowlist: z.array(address),
  requiredAttributes: z.record(z.string(), z.string()),
  deliverBy: z.number().int().positive(),
  expiry: z.number().int().positive(),
  nonce: bytes32,
});
export type MandateDraft = z.infer<typeof MandateDraft>;

// Usulan keranjang dari LLM. Hanya usulan: tidak ditandatangani dan tidak dikirim ke chain.
export const CartProposal = z.object({
  merchant: address,
  total: digits,
  unitPrice: digits,
  qty: z.number().int().positive(),
  attributesHash: bytes32,
  shipBy: z.number().int().positive(),
  reason: z.string().max(500),
});
export type CartProposal = z.infer<typeof CartProposal>;
