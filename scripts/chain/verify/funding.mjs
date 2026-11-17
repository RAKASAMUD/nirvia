import fs from "node:fs";
import { createPublicClient, http, parseAbi } from "viem";
const pub = createPublicClient({ transport: http("https://evm-testnet.qore.host") });
const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
const abi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const owner = "0x96ECA32a47c40c593E1630E849a02e86b1207503";
const agentEvm = "0xd5c58fe499000f5f03bd74b6997c2f6b7279fd13";
const ownerQor = "qor1jmk2x2j8csx9j0skxr5yngpws6cjqagre3dya8";
const agentQor = "qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc";
const rest = "https://api-testnet.qore.host";
const bank = async (a) => (await (await fetch(`${rest}/cosmos/bank/v1beta1/balances/${a}`)).json()).balances;
const out = {
  ownerFusdEvm: (await pub.readContract({ address: FUSD, abi, functionName: "balanceOf", args: [owner] })).toString(),
  agentFusdEvm: (await pub.readContract({ address: FUSD, abi, functionName: "balanceOf", args: [agentEvm] })).toString(),
  ownerBank: await bank(ownerQor),
  agentBank: await bank(agentQor),
};
console.log(JSON.stringify(out, null, 1).slice(0, 1200));
