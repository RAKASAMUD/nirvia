import { createPublicClient, http, parseAbi } from "viem";
const pub = createPublicClient({ transport: http("https://evm-testnet.qore.host") });
const TOKEN = "0x81002be9d3161cDe8c99dFB141931A2CEc495B3e";
const abi = parseAbi(["function decimals() view returns (uint8)", "function symbol() view returns (string)", "function totalSupply() view returns (uint256)"]);
const [d, s, t] = await Promise.all([pub.readContract({ address: TOKEN, abi, functionName: "decimals" }), pub.readContract({ address: TOKEN, abi, functionName: "symbol" }), pub.readContract({ address: TOKEN, abi, functionName: "totalSupply" })]);
console.log(JSON.stringify({ decimals: d, symbol: s, totalSupply: t.toString() }));
