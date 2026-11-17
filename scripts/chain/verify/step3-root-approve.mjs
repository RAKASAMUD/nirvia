// Task 0 Step 3 (partial): the buyer (root key) approves the escrow directly, NOT through the agent authenticator.
// Checks: the approve tx succeeds on-chain and sets the allowance. The agent's spent counter is not exposed by REST,
// so spent is not measured here (see docs/spike-verification.md). Secrets are read at runtime and never printed.
import { readEnv, keyBundle } from "../lib/chain.mjs";
import { walletFor, pub, evmTx, TOKEN, ESCROW, erc20, encodeFunctionData } from "../lib/evm.mjs";

const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const wallet = walletFor(keys.privateKey);
const buyer = keys.evm;
const APPROVE = 1000000n; // 1 mfUSD (6 decimals)

// The chain rejects ANY EVM tx from the root account while its EVM window is closed (observed after Step 2).
// Open a window with the same caps the S1 spike used (7200 blocks, 60 txs, 50 QOR value cap), then approve.
const windowNow = await (await fetch(`https://api-testnet.qore.host/qorechain/pqc/v1/evm_window/${keys.cosmos}`)).json();
if (windowNow.live !== true) {
  const { openEvmWindowMsg } = await import("@qorechain/sdk");
  const { sendEth } = await import("../lib/chain.mjs");
  const open = await sendEth({ keys, messages: [openEvmWindowMsg({ sender: keys.cosmos, blocks: 7200, maxTxs: 60, maxValue: "50000000" })], signMode: "hybrid", gasLimit: 400000 });
  console.log("open window tx:", JSON.stringify({ stage: open.stage, code: open.code, txhash: open.txhash, gasUsed: open.gasUsed }));
  if (open.code !== 0) { console.log("RESULT: open window FAILED"); process.exit(1); }
}

const allowBefore = await pub.readContract({ address: TOKEN, abi: erc20, functionName: "allowance", args: [buyer, ESCROW] });
const r = await evmTx(wallet, { to: TOKEN, data: encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, APPROVE] }) }, "root approve escrow 1 mfUSD");
const allowAfter = await pub.readContract({ address: TOKEN, abi: erc20, functionName: "allowance", args: [buyer, ESCROW] });
console.log(JSON.stringify({ ...r, buyer: buyer, allowanceBefore: allowBefore.toString(), allowanceAfter: allowAfter.toString() }));
console.log(r.status === "success" && allowAfter === APPROVE ? "RESULT: PASS (root approve ok, allowance set)" : "RESULT: FAIL");
