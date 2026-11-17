// Probe: is the EVM-auth digest sensitive to the casing of `to`? One approve, lowercase `to`.
import fs from "node:fs";
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { ESCROW, TOKEN, encodeFunctionData, erc20 } from "../lib/evm.mjs";
import { privateKeyToAccount } from "viem/accounts";
const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY);
const provider = { request: async ({ params }) => agent.signMessage({ message: { raw: params[0] } }) };
const toLower = TOKEN.toLowerCase();
const data = encodeFunctionData({ abi: erc20, functionName: "approve", args: [ESCROW, 10000000n] });
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: agent.address })).nonce;
const msg = await sdk.buildMetaMaskExecuteEvm({ provider, address: agent.address, relayer: keys.cosmos, chainId: CHAIN_ID, account: X_QOR, to: toLower, value: "0", data, gasLimit: 150000, nonce, digestVersion: "v1" });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 1200000 });
console.log(JSON.stringify({ variant: "digest v1, to lowercase", nonce: String(nonce), code: res.code, txhash: res.txhash, events: (res.events||[]).map(e=>e.type), log: res.log || res.rawLog }, null, 1));
