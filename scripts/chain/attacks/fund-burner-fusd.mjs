// Kirim fUSD dari akun BUYER testnet (kunci di .env.local, tidak dicetak) ke alamat EVM burner (argumen).
// Dipakai uji alur penuh di chain. Mencetak hash, status receipt, dan blok saja.
import { pub, FUSD, walletFor } from "./evm.mjs";
import { parseAbi } from "viem";
import { ensureWindow } from "./window.mjs";

const to = process.argv[2];
const amount = BigInt(process.argv[3] ?? "3000000"); // 6 desimal, default 3 fUSD
if (!/^0x[0-9a-fA-F]{40}$/.test(to ?? "")) { console.error("alamat EVM tidak valid"); process.exit(1); }
const abi = parseAbi(["function transfer(address to,uint256 amount) returns (bool)"]);
// Tx ERC-20 dari akun eth-native butuh EVM window hidup (lihat window.mjs).
const win = await ensureWindow("BUYER", { maxTxs: 12 });
const { wallet, address } = walletFor("BUYER");
const hash = await wallet.writeContract({ address: FUSD, abi, functionName: "transfer", args: [to, amount] });
const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 180000 });
console.log(JSON.stringify({ step: "fund-fusd", windowOpenedTx: win.txhash ?? null, from: address, to, amount: amount.toString(), txhash: hash, status: receipt.status, block: Number(receipt.blockNumber) }));
process.exit(receipt.status === "success" ? 0 : 2);
