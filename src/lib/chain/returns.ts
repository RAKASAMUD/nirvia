import { encodeAbiParameters, parseAbi, type Hex } from "viem";

// Retur (US-7) sesuai NirviaEscrow: startReturn (pembeli, ditandatangani kunci mandat), confirmReturn / rejectReturn
// (merchant, dalam returnWindow), claimReturnRefund (pembeli, setelah returnWindow kalau merchant diam).

export const returnAbi = parseAbi([
  "function returnWindow() view returns (uint64)",
  "function startReturn(uint256 orderId, bytes returnMsg, bytes returnSig, bytes buyerPk)",
  "function confirmReturn(uint256 orderId)",
  "function rejectReturn(uint256 orderId, bytes32 reasonHash)",
  "function claimReturnRefund(uint256 orderId)",
]);

// Pesan yang ditandatangani pembeli = abi.encode(orderId, cartHash).
export function returnMessage(orderId: bigint, cartHash: Hex): Hex {
  return encodeAbiParameters([{ type: "uint256" }, { type: "bytes32" }], [orderId, cartHash]);
}

export type ReturnStage = "unavailable" | "can-request" | "pending" | "claimable" | "rejected" | "refunded";

export function returnStage(o: { state: number; returnStatus: number; returnedAt: bigint }, now: bigint, window: bigint): ReturnStage {
  if (o.returnStatus === 1 && o.state === 4) return "refunded";
  if (o.returnStatus === 2) return "rejected";
  if (o.returnStatus === 1) return now < o.returnedAt + window ? "pending" : "claimable";
  return o.state === 2 ? "can-request" : "unavailable";
}
