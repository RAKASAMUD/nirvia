// Task 10 Step 2 (A5): agent memanggil fungsi yang TIDAK ada di allowed_evm_calls (transfer fUSD).
// Harapan: tx code 10, atau event abstractaccount_execution_failed. Selain itu tes GAGAL.
import { privateKeyToAccount } from "viem/accounts";
import { readEnv } from "./lib/chain.mjs";
import { TOKEN, erc20, encodeFunctionData } from "./lib/evm.mjs";
import { executeAsAgent, record } from "./lib/agent.mjs";

const recipient = privateKeyToAccount(readEnv().DEPLOYER_PRIVATE_KEY).address; // alamat publik owner, bukan kunci
const data = encodeFunctionData({ abi: erc20, functionName: "transfer", args: [recipient, 1n] });
const row = await executeAsAgent({ label: "A5 transfer 1 unit fUSD (tidak di allowed_evm_calls)", to: TOKEN, data, signedGas: 150000 });
const blocked = row.code === 10 || row.outcome === "execution-failed";
row.result = blocked ? "PASS" : "FAIL";
record(row);
console.log(JSON.stringify(row));
process.exit(blocked ? 0 : 1);
