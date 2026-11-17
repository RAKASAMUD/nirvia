// Task 0 Step 6: convert 1 fUSD bank coin to its ERC-20 form with MsgConvertCoin (Cosmos lane, hybrid signed),
// then read balanceOf on the real fUSD contract. Secrets are read at runtime and never printed.
// The SDK registry does not know cosmos.evm.erc20.v1.MsgConvertCoin, so it is registered here (fields per the proto:
// coin=1 (Coin: denom=1, amount=2), receiver=2, sender=3).
import * as sdk from "@qorechain/sdk";
import { BinaryWriter } from "cosmjs-types/binary";
import { getAddress, parseAbi } from "viem";
import { readEnv, keyBundle, getAccount, broadcastAndWait, CHAIN_ID, REST } from "../lib/chain.mjs";
import { pub } from "../lib/evm.mjs";

const TYPE_URL = "/cosmos.evm.erc20.v1.MsgConvertCoin";
const FUSD = getAddress("0x97143B771D34ddb9130b807b135Ae675A5a963CA"); // full address from docs/dashboard/faucet.md
const DENOM = `erc20:${FUSD}`; // EIP-55 spelling, case-sensitive
const AMOUNT = "1000000"; // 1 fUSD (6 decimals)

const encodeConvert = (m) => {
  const coin = BinaryWriter.create();
  coin.uint32(10).string(m.coin.denom);
  coin.uint32(18).string(m.coin.amount);
  const w = BinaryWriter.create();
  w.uint32(10).bytes(coin.finish());
  w.uint32(18).string(m.receiver);
  w.uint32(26).string(m.sender);
  return w;
};
const GeneratedType = {
  encode: (m) => encodeConvert(m),
  fromPartial: (o) => o,
  decode: () => { throw new Error("decode not used"); },
};

const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

const before = await pub.readContract({ address: FUSD, abi: erc20, functionName: "balanceOf", args: [keys.evm] });
console.log("fUSD ERC-20 balance before:", before.toString());

const registry = sdk.qorechainRegistry();
registry.register(TYPE_URL, GeneratedType);
const msg = { typeUrl: TYPE_URL, value: { coin: { denom: DENOM, amount: AMOUNT }, receiver: keys.evm, sender: keys.cosmos } };

// Same sign+broadcast flow as lib/chain.mjs sendEth, but with the registry that knows the type.
const gasLimit = 600000;
const { accountNumber, sequence } = await getAccount(keys.cosmos);
const signer = new sdk.EthNativeSigner(keys, { signMode: "hybrid", rest: REST, registry });
const signBytesVersion = await signer.resolveSignBytesVersion(CHAIN_ID);
const fee = { amount: [{ denom: "uqor", amount: String(Math.ceil(gasLimit * 0.1 * 1.2) + 1) }], gas: String(gasLimit) };
const signed = signer.sign({ account: keys, chainId: CHAIN_ID, accountNumber, sequence, messages: [msg], fee, memo: "", signBytesVersion, encodeMessage: (m) => registry.encodeAsAny(m) });
const res = await broadcastAndWait(signed.txRawBytes);
console.log(JSON.stringify({ stage: res.stage, code: res.code, codespace: res.codespace, txhash: res.txhash, gasUsed: res.gasUsed, log: res.code !== 0 ? res.log : undefined }));

if (res.code !== 0) { console.log("RESULT: FAIL (convert rejected)"); process.exit(1); }

const after = await pub.readContract({ address: FUSD, abi: erc20, functionName: "balanceOf", args: [keys.evm] });
console.log("fUSD ERC-20 balance after:", after.toString());
console.log(after > before ? "RESULT: PASS (ERC-20 balance rose by 1 fUSD, 6 decimals)" : "RESULT: FAIL (balance did not rise)");
