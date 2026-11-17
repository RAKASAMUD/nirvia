// Shared EVM-side helpers (viem) for S1/S3. Spike only.
import { createPublicClient, createWalletClient, http, defineChain, parseAbi, encodeFunctionData, toHex, getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { EVM_RPC } from "./chain.mjs";

export const chain = defineChain({ id: 9800, name: "qorechain-diana", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: [EVM_RPC] } } });
const transport = () => http(EVM_RPC, { fetchOptions: { headers: { "user-agent": "nirvia-spike/0.1" } } });
export const pub = createPublicClient({ chain, transport: transport() });
export function walletFor(pk) {
  return createWalletClient({ chain, account: privateKeyToAccount(pk), transport: transport() });
}
export const ESCROW = getAddress("0x5c817A22039D1F3f1FC4f85a7A214aa35AC74C4F");
export const TOKEN = getAddress("0x81002be9d3161cDe8c99dFB141931A2CEc495B3e");
export const erc20 = parseAbi(["function mint(address to,uint256 amount)", "function approve(address spender,uint256 amount) returns (bool)", "function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function transfer(address to,uint256 amount) returns (bool)"]);
export const escrowAbi = parseAbi([
  "function openOrder((bytes pubkey,bytes signature,bytes message) intent,(bytes pubkey,bytes signature,bytes message) cart,uint256 total) returns (bytes32)",
]);
export { encodeFunctionData, toHex };

export async function evmTx(wallet, req, label) {
  const gas = await pub.estimateGas({ account: wallet.account, ...req });
  const hash = await wallet.sendTransaction({ ...req, gas: (gas * 12n) / 10n });
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 120000 });
  return { label, hash, status: rc.status, gasUsed: rc.gasUsed.toString() };
}
