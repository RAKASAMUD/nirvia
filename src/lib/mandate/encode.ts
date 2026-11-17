import { decodeAbiParameters, encodeAbiParameters, keccak256, stringToHex, toHex, type Hex } from "viem";
import { mandateTuple } from "@/lib/relay/abi";
import type { MandateDraft } from "@/lib/mandate/schema";

// Bentuk Mandate di kontrak (NirviaTypes.sol). Urutan field sama dengan mandateTuple.
export type Mandate = {
  escrow: Hex;
  chainId: bigint;
  buyer: Hex;
  agent: Hex;
  buyerKeyHash: Hex;
  maxTotal: bigint;
  maxUnitPrice: bigint;
  quantity: number;
  merchantAllowlist: Hex[];
  attributesHash: Hex;
  deliverBy: bigint;
  expiry: bigint;
  nonce: Hex;
};

// Hash atribut yang diminta. Urutan kunci tidak mengubah hasil (JSON diurutkan).
export function attributesHashOf(attrs: Record<string, string>): Hex {
  const canonical = JSON.stringify(Object.keys(attrs).sort().map((k) => [k, attrs[k]]));
  return keccak256(stringToHex(canonical));
}

export function buildMandate(
  draft: MandateDraft,
  p: { escrow: Hex; buyer: Hex; agent: Hex; buyerPk: Uint8Array },
): Mandate {
  return {
    escrow: p.escrow,
    chainId: BigInt(draft.chainId),
    buyer: p.buyer,
    agent: p.agent,
    buyerKeyHash: keccak256(toHex(p.buyerPk)),
    maxTotal: BigInt(draft.maxTotal),
    maxUnitPrice: BigInt(draft.maxUnitPrice),
    quantity: draft.quantity,
    merchantAllowlist: draft.merchantAllowlist as Hex[], // sudah divalidasi regex 0x40-hex di schema
    attributesHash: attributesHashOf(draft.requiredAttributes),
    deliverBy: BigInt(draft.deliverBy),
    expiry: BigInt(draft.expiry),
    nonce: draft.nonce as Hex,
  };
}

export function encodeMandate(m: Mandate): Hex {
  return encodeAbiParameters([mandateTuple], [m]);
}

// viem mengembalikan alamat ber-checksum. Dinormalkan ke huruf kecil supaya sama dengan input.
export function decodeMandate(bytes: Hex): Mandate {
  const [m] = decodeAbiParameters([mandateTuple], bytes);
  return {
    ...m,
    escrow: m.escrow.toLowerCase() as Hex,
    buyer: m.buyer.toLowerCase() as Hex,
    agent: m.agent.toLowerCase() as Hex,
    merchantAllowlist: m.merchantAllowlist.map((a) => a.toLowerCase() as Hex),
  } as Mandate;
}
