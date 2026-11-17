// Bukti A5: saldo fUSD agent dan owner sebelum/sesudah tx A5, plus log Transfer ERC-20 di blok tx.
// Read-only. Tidak mengirim tx. Alamat publik saja, tanpa kunci.
import { privateKeyToAccount } from "viem/accounts";
import { readEnv } from "../lib/chain.mjs";
import { pub, TOKEN, erc20 } from "../lib/evm.mjs";

const REST = "https://api-testnet.qore.host";
const UA = { "user-agent": "nirvia-spike/0.1" };
const TX = "B417445E7E67537F40F5D1A67FC1EED3AFAD92232E0A2AF1EBC5B882D207FC9F";
const AGENT_EVM = "0xd5c58fe499000f5f03bd74b6997c2f6b7279fd13"; // X_EVM dari S1
const OWNER_EVM = privateKeyToAccount(readEnv().DEPLOYER_PRIVATE_KEY).address;

const tr = (await (await fetch(`${REST}/cosmos/tx/v1beta1/txs/${TX}`, { headers: UA })).json()).tx_response;
const h = BigInt(tr.height);
const bal = (who, n) => pub.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [who], blockNumber: n });

const out = {
  tx: TX, height: String(h), code: tr.code,
  agent: { before: String(await bal(AGENT_EVM, h - 1n)), after: String(await bal(AGENT_EVM, h)) },
  owner: { before: String(await bal(OWNER_EVM, h - 1n)), after: String(await bal(OWNER_EVM, h)) },
};
const logs = await pub.getLogs({ address: TOKEN, fromBlock: h, toBlock: h });
out.transferLogsInBlock = logs.map((l) => ({ topics: l.topics, data: l.data, tx: l.transactionHash }));
console.log(JSON.stringify(out, null, 2));
