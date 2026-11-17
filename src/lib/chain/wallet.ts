import { createWalletClient, custom, type Abi, type Hex } from "viem";
import { qorechainTestnet } from "@/lib/chain/testnet";

// Wallet EVM yang disuntikkan browser (mis. MetaMask). Kunci EVM tidak pernah ada di aplikasi.
type Eth = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

function injected(): Eth {
  const eth = (globalThis as { ethereum?: Eth }).ethereum;
  if (!eth) throw new Error("NO_WALLET");
  return eth;
}

export async function connectWallet(): Promise<Hex> {
  const accounts = (await injected().request({ method: "eth_requestAccounts" })) as Hex[];
  return accounts[0];
}

export async function sendViaWallet(p: {
  account: Hex;
  address: Hex;
  abi: Abi;
  functionName: string;
  args: unknown[];
}): Promise<Hex> {
  const wallet = createWalletClient({ account: p.account, chain: qorechainTestnet, transport: custom(injected() as never) });
  return wallet.writeContract({ address: p.address, abi: p.abi, functionName: p.functionName, args: p.args } as never);
}
