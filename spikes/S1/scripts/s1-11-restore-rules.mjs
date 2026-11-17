// Restore the full EVM rule (MsgUpdateSpendingRules replaces all rules; the send probe had overwritten it).
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID } from "../lib/chain.mjs";
import { ESCROW, TOKEN } from "../lib/evm.mjs";
import { toFunctionSelector } from "viem";
const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const rule = {
  id: "agent-evm", enabled: true, perTxLimit: "1000000", dailyLimit: "2000000",
  allowedDenoms: ["uqor", `erc20/${TOKEN}`],
  denomLimits: [{ denom: `erc20/${TOKEN}`, perTxLimit: "3000000", dailyLimit: "5000000" }],
  allowedEvmCalls: [`${ESCROW}/${toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)")}`, `${TOKEN}/${toFunctionSelector("approve(address,uint256)")}`],
};
const msg = sdk.msg.abstractaccount.updateSpendingRules({ owner: keys.cosmos, accountAddress: X_QOR, rules: [rule] });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
console.log(JSON.stringify({ code: res.code, txhash: res.txhash, log: res.log }));
