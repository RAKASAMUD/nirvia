import { erc20Abi, type Hex } from "viem";
import { sendViaWallet } from "@/lib/chain/wallet";

// Approve plafon dari wallet EVM pembeli (wallet yang disuntikkan browser).
export function approveCeiling(p: { token: Hex; spender: Hex; amount: bigint; buyer: Hex }): Promise<Hex> {
  return sendViaWallet({ account: p.buyer, address: p.token, abi: erc20Abi, functionName: "approve", args: [p.spender, p.amount] });
}
