import { decodeAbiParameters, encodeAbiParameters, keccak256, stringToHex, toHex, type Hex } from "viem";
import { cartTuple, mandateTuple } from "@/lib/relay/abi";
import type { MandateDraft } from "@/lib/mandate/schema";

// Bentuk Cart dan ShipClaim di kontrak (NirviaTypes.sol).
export type Cart = {
  escrow: Hex;
  chainId: bigint;
  merchant: Hex;
  intentHash: Hex;
  total: bigint;
  unitPrice: bigint;
  qty: number;
  attributesHash: Hex;
  shipBy: bigint;
  cartNonce: Hex;
};

export type ShipClaim = {
  orderId: bigint;
  cartHash: Hex;
  courier: string;
  waybill: string;
  shippedAt: bigint;
};

const shipClaimTuple = {
  type: "tuple",
  components: [
    { name: "orderId", type: "uint256" },
    { name: "cartHash", type: "bytes32" },
    { name: "courier", type: "string" },
    { name: "waybill", type: "string" },
    { name: "shippedAt", type: "uint64" },
  ],
} as const;

export function buildCart(p: {
  escrow: Hex;
  merchant: Hex;
  intentHash: Hex;
  total: string;
  unitPrice: string;
  qty: number;
  attributesHash: Hex;
  shipBy: number;
  cartNonce: Hex;
}): Cart {
  return {
    escrow: p.escrow,
    chainId: 9800n,
    merchant: p.merchant,
    intentHash: p.intentHash,
    total: BigInt(p.total),
    unitPrice: BigInt(p.unitPrice),
    qty: p.qty,
    attributesHash: p.attributesHash,
    shipBy: BigInt(p.shipBy),
    cartNonce: p.cartNonce,
  };
}

export function encodeCart(c: Cart): Hex {
  return encodeAbiParameters([cartTuple], [c]);
}

export function decodeCart(bytes: Hex): Cart {
  const [c] = decodeAbiParameters([cartTuple], bytes);
  return { ...c, escrow: c.escrow.toLowerCase() as Hex, merchant: c.merchant.toLowerCase() as Hex } as Cart;
}

export function encodeShipClaim(s: ShipClaim): Hex {
  return encodeAbiParameters([shipClaimTuple], [s]);
}

export function decodeShipClaim(bytes: Hex): ShipClaim {
  const [s] = decodeAbiParameters([shipClaimTuple], bytes);
  return { ...s } as ShipClaim;
}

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
