// S1/S3 step 2: fund the abstract account, mint mock fUSD to it, and link the agent key (evm-only, bounded rules).
import fs from "node:fs";
import { bech32 } from "@scure/base";
import * as sdk from "@qorechain/sdk";
import { signAuthenticatorLinkEip191 } from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST, UA, hex } from "../lib/chain.mjs";
import { ESCROW, TOKEN, erc20, evmTx, walletFor, encodeFunctionData, toHex } from "../lib/evm.mjs";
import { privateKeyToAccount } from "viem/accounts";

const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc"; // abstract account created in step 1
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const owner = keys.cosmos;
const xBytes = bech32.fromWords(bech32.decode(X_QOR, 200).words);
const X_EVM = "0x" + hex(xBytes);
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY);
const state = { X_QOR, X_EVM, owner, agent: agent.address, steps: [] };

const LINK_ONLY = process.argv.includes("--link-only"); // fund + mint already done in an earlier run (txs recorded below)
if (LINK_ONLY) {
  state.steps.push({ step: "fund X 5 QOR", code: 0, txhash: "2FAE3EE054F1F490343C434850030CDB422395964DE50BA3AC7E043CF5F68281" });
  state.steps.push({ step: "mint 50 mfUSD to X", status: "success", hash: "0x8b3740bcd38a36baa2caa54ff840cd523e63f2485b71b5f96dc3b49be5b187ff" });
} else {
  // (a) fund X with native QOR (uqor) from the owner.
  const send = sdk.msg ? { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner, toAddress: X_QOR, amount: [{ denom: "uqor", amount: "5000000" }] } } : null;
  const fund = await sendEth({ keys, messages: [send], signMode: "hybrid", gasLimit: 300000 });
  state.steps.push({ step: "fund X 5 QOR", code: fund.code, txhash: fund.txhash, log: fund.log });
  console.log("fund:", fund.code, fund.txhash);
  
  // (b) mint mock fUSD to X (EVM tx from the owner key; owner window is open).
  const w = walletFor(env.DEPLOYER_PRIVATE_KEY);
  const mint = await evmTx(w, { to: TOKEN, data: encodeFunctionData({ abi: erc20, functionName: "mint", args: [X_EVM, 50000000n] }) }, "mint 50 mfUSD to X");
  state.steps.push(mint); console.log("mint:", mint.status, mint.hash);
  
  
}
// (c) link the agent key: possession proof (EIP-191 by the agent), owner-signed [UpdateSpendingRules, RegisterAuthenticator].
const proof = signAuthenticatorLinkEip191({ chainId: CHAIN_ID, account: X_QOR, privateKey: env.AGENT_PRIVATE_KEY });
const expiryUnix = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
const openSel = (await import("viem")).toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)");
const approveSel = (await import("viem")).toFunctionSelector("approve(address,uint256)");
const rule = {
  id: "agent-evm",
  enabled: true,
  perTxLimit: "1000000",          // uqor, value moves only
  dailyLimit: "2000000",
  allowedDenoms: ["uqor", `erc20/${TOKEN}`],
  denomLimits: [{ denom: `erc20/${TOKEN}`, perTxLimit: "3000000", dailyLimit: "5000000" }], // 6-decimal token: 3 / 5 mfUSD
  allowedEvmCalls: [`${ESCROW}/${openSel}`, `${TOKEN}/${approveSel}`],
};
state.rule = rule;
const linkMsgs = sdk.linkAuthenticatorMsgs({
  owner, account: X_QOR, chainId: CHAIN_ID,
  scheme: proof.scheme, pubkey: proof.pubkey, permissions: ["evm"], expiryUnix, label: "agent-s1",
  possessionProof: proof.possessionProof, spendingRule: rule,
});
const link = await sendEth({ keys, messages: linkMsgs, signMode: "hybrid", gasLimit: 600000 });
state.steps.push({ step: "link agent authenticator + rules", code: link.code, txhash: link.txhash, log: link.log, msgTypes: linkMsgs.map((m) => m.typeUrl) });
console.log("link:", link.code, link.txhash, linkMsgs.map((m) => m.typeUrl.split(".").pop()));
const acct = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}`, { headers: UA })).json();
state.accountAfterLink = acct;
console.log("account after link:", JSON.stringify(acct).slice(0, 400));
fs.writeFileSync(new URL("../out/s1-state.json", import.meta.url), JSON.stringify(state, null, 2));
