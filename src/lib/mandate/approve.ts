import { createWalletClient, custom, defineChain, erc20Abi, type Hex } from "viem";

// Chain QoreChain testnet (EVM chain ID 9800).
export const qorechainTestnet = defineChain({
  id: 9800,
  name: "QoreChain testnet",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: ["https://evm-testnet.qore.host"] } },
});

// Approve plafon dari wallet EVM pembeli (wallet yang disuntikkan browser). Kunci EVM tidak pernah ada di aplikasi.
export async function approveCeiling(p: {
  token: Hex;
  spender: Hex;
  amount: bigint;
  buyer: Hex;
}): Promise<Hex> {
  const eth = (globalThis as { ethereum?: unknown }).ethereum;
  if (!eth) throw new Error("NO_WALLET");
  const wallet = createWalletClient({ account: p.buyer, chain: qorechainTestnet, transport: custom(eth as never) });
  return wallet.writeContract({
    address: p.token,
    abi: erc20Abi,
    functionName: "approve",
    args: [p.spender, p.amount],
  });
}
