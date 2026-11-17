// Probe: same EIP-191 provider on the Native lane (MsgExecuteCosmos, 1 uqor from X to the owner).
import * as sdk from "@qorechain/sdk";
import { readEnv, keyBundle, sendEth, CHAIN_ID, REST } from "../lib/chain.mjs";
import { privateKeyToAccount } from "viem/accounts";
const X_QOR = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const agent = privateKeyToAccount(env.AGENT_PRIVATE_KEY);
const provider = { request: async ({ params }) => agent.signMessage({ message: { raw: params[0] } }) };
const nonce = (await sdk.fetchAuthNonce({ rest: REST, address: X_QOR, pubkey: agent.address })).nonce;
const msg = await sdk.buildMetaMaskExecuteCosmos({ provider, address: agent.address, relayer: keys.cosmos, chainId: CHAIN_ID, account: X_QOR, to: keys.cosmos, amount: "1uqor", nonce });
const res = await sendEth({ keys, messages: [msg], signMode: "hybrid", gasLimit: 400000 });
console.log(JSON.stringify({ lane: "cosmos", nonce: String(nonce), code: res.code, txhash: res.txhash, events: (res.events||[]).map(e=>e.type), log: res.log || res.rawLog }, null, 1));
