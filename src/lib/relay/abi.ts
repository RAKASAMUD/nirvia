// ABI kontrak produksi, diambil dari artefak forge (forge inspect NirviaEscrow abi).

export const erc20BalanceAbi = [
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "who", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
] as const;

export const escrowRelayAbi = [
  {
    type: "function",
    name: "openOrder",
    inputs: [
      { name: "mandateMsg", type: "bytes" },
      { name: "mandateSig", type: "bytes" },
      { name: "buyerPk", type: "bytes" },
      { name: "cartMsg", type: "bytes" },
      { name: "cartSig", type: "bytes" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "orderIdByCartHash",
    inputs: [{ name: "", type: "bytes32" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "orderOf",
    inputs: [{ name: "orderId", type: "uint256" }],
    outputs: [
      {
        name: "",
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
      },
    ],
    stateMutability: "view",
  },
] as const;

// Tuple untuk mendekode mandateMsg dan cartMsg (urutan field sama dengan NirviaTypes.sol).
export const mandateTuple = {
  type: "tuple",
  components: [
    { name: "escrow", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "buyer", type: "address" },
    { name: "agent", type: "address" },
    { name: "buyerKeyHash", type: "bytes32" },
    { name: "maxTotal", type: "uint256" },
    { name: "maxUnitPrice", type: "uint256" },
    { name: "quantity", type: "uint32" },
    { name: "merchantAllowlist", type: "address[]" },
    { name: "attributesHash", type: "bytes32" },
    { name: "deliverBy", type: "uint64" },
    { name: "expiry", type: "uint64" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const cartTuple = {
  type: "tuple",
  components: [
    { name: "escrow", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "merchant", type: "address" },
    { name: "intentHash", type: "bytes32" },
    { name: "total", type: "uint256" },
    { name: "unitPrice", type: "uint256" },
    { name: "qty", type: "uint32" },
    { name: "attributesHash", type: "bytes32" },
    { name: "shipBy", type: "uint64" },
    { name: "cartNonce", type: "bytes32" },
  ],
} as const;
