// ABI untuk halaman order. Sesuai contracts/src/NirviaEscrow.sol dan NirviaCourt.sol.
export const STATE_LABEL = ["belum ada", "terbuka", "sudah dikirim", "dana dicairkan ke merchant", "dana dikembalikan ke pembeli"] as const;
export const OUTCOME_LABEL = ["sengketa ditolak: merchant menang, deposit pembeli ke merchant", "refund ke pembeli, merchant didenda"] as const;

const orderTuple = {
  type: "tuple",
  components: [
    { name: "buyer", type: "address" },
    { name: "agent", type: "address" },
    { name: "merchant", type: "address" },
    { name: "total", type: "uint256" },
    { name: "shipBy", type: "uint64" },
    { name: "paidAt", type: "uint64" },
    { name: "shippedAt", type: "uint64" },
    { name: "intentHash", type: "bytes32" },
    { name: "cartHash", type: "bytes32" },
    { name: "shipHash", type: "bytes32" },
    { name: "buyerKeyHash", type: "bytes32" },
    { name: "returnStatus", type: "uint8" },
    { name: "returnedAt", type: "uint64" },
    { name: "state", type: "uint8" },
  ],
} as const;

export const escrowAbi = [
  { type: "function", name: "orderOf", stateMutability: "view", inputs: [{ name: "orderId", type: "uint256" }], outputs: [orderTuple] },
  { type: "function", name: "stateOf", stateMutability: "view", inputs: [{ name: "orderId", type: "uint256" }], outputs: [{ type: "uint8" }] },
  { type: "function", name: "release", stateMutability: "nonpayable", inputs: [{ name: "orderId", type: "uint256" }], outputs: [] },
] as const;

export const courtAbi = [
  { type: "function", name: "disputed", stateMutability: "view", inputs: [{ name: "", type: "uint256" }], outputs: [{ type: "bool" }] },
  {
    type: "event", name: "DisputeResolved",
    inputs: [
      { name: "orderId", type: "uint256", indexed: true },
      { name: "outcome", type: "uint8", indexed: false },
      { name: "fine", type: "uint256", indexed: false },
    ],
  },
] as const;

export type OrderView = {
  buyer: `0x${string}`; merchant: `0x${string}`; total: bigint; shipBy: bigint; shippedAt: bigint; state: number;
};
