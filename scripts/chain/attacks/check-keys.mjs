import { assertChainKey } from "./tuples.mjs";
for (const r of ["BUYER", "MERCHANT", "MERCHANT2", "AGENTEOA"]) console.log(JSON.stringify(assertChainKey(r)));
