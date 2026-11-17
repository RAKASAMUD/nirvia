import fs from "node:fs";
import { createPublicClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
const env = {};
for (const l of fs.readFileSync("../../.env.local", "utf8").split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.+)$/); if (m) env[m[1]] = m[2]; }
const addr = privateKeyToAccount(env.DEPLOYER_PRIVATE_KEY.startsWith("0x") ? env.DEPLOYER_PRIVATE_KEY : "0x" + env.DEPLOYER_PRIVATE_KEY).address;
const pub = createPublicClient({ transport: http("https://evm-testnet.qore.host") });
const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
const abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)"]);
const [bal, dec, qor] = await Promise.all([
  pub.readContract({ address: FUSD, abi, functionName: "balanceOf", args: [addr] }),
  pub.readContract({ address: FUSD, abi, functionName: "decimals" }),
  pub.getBalance({ address: addr }),
]);
console.log(JSON.stringify({ deployerHasKey: true, fusdRaw: bal.toString(), decimals: dec, qorWei: qor.toString(), chain: await pub.getChainId() }));
