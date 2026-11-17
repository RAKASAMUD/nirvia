// Task 10 Step 2 (A5) sebagai matriks dengan bukti saldo, bukan hanya code.
// (a) selector di luar allowlist pada kontrak yang di-allow (ESCROW)
// (b) kontrak yang tidak di-allow (TOKEN, transfer fUSD)
// (c) kontrol positif: method yang di-allow (ESCROW.openOrder), harus sampai ke EVM
// Setiap baris: tx hash, code, outcome, event, dan delta saldo fUSD agent dan owner.
import { privateKeyToAccount } from "viem/accounts";
import { encodeFunctionData, toFunctionSelector } from "viem";
import { readEnv } from "./lib/chain.mjs";
import { pub, TOKEN, ESCROW, erc20, escrowAbi } from "./lib/evm.mjs";
import { executeAsAgent, record, X_QOR } from "./lib/agent.mjs";

const AGENT_EVM = "0xd5c58fe499000f5f03bd74b6997c2f6b7279fd13";
const OWNER_EVM = privateKeyToAccount(readEnv().DEPLOYER_PRIVATE_KEY).address;
const bal = (who) => pub.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [who] });

async function run(label, to, data, signedGas) {
  const aBefore = await bal(AGENT_EVM);
  const oBefore = await bal(OWNER_EVM);
  const row = await executeAsAgent({ label, to, data, signedGas });
  const aAfter = await bal(AGENT_EVM);
  const oAfter = await bal(OWNER_EVM);
  row.balance = {
    agentDelta: (aAfter - aBefore).toString(),
    ownerDelta: (oAfter - oBefore).toString(),
  };
  row.allowlistedContract = to;
  record(row);
  console.log(JSON.stringify(row));
  return row;
}

// (a) selector approve(address,uint256) dikirim ke ESCROW. Bukan method yang di-allow.
const aData = encodeFunctionData({ abi: erc20, functionName: "approve", args: [OWNER_EVM, 1n] });
await run("(a) selector di luar allowlist pada ESCROW (approve)", ESCROW, aData, 150000);

// (b) transfer 1 unit fUSD ke owner. TOKEN tidak ada di allowed_evm_calls setelah setup-agent.
const bData = encodeFunctionData({ abi: erc20, functionName: "transfer", args: [OWNER_EVM, 1n] });
await run("(b) transfer fUSD pada TOKEN (kontrak tidak di-allow)", TOKEN, bData, 150000);

// (c) kontrol positif: openOrder di ESCROW (di-allow). Argumen dummy, jadi EVM diharapkan revert.
const cData = encodeFunctionData({
  abi: escrowAbi,
  functionName: "openOrder",
  args: [{ pubkey: "0x", signature: "0x", message: "0x" }, { pubkey: "0x", signature: "0x", message: "0x" }, 1n],
});
await run("(c) kontrol: openOrder di ESCROW (di-allow), argumen dummy", ESCROW, cData, 900000);
