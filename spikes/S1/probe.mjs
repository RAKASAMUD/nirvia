import * as sdk from "@qorechain/sdk";
const need = ["EthNativeSigner","signClassicalEth","signHybridEth","buildRegisterPqcKeyMsg","signProofOfPossession","addressesFrom20","generatePqcKeypair","fetchEvmWindow","openEvmWindowMsg","closeEvmWindowMsg","msg","fetchAuthNonce","fetchSpendingRules","fetchAuthenticators","buildMetaMaskExecuteEvm","executeEvmMsg","linkAuthenticatorMsgs","signAuthenticatorLinkEip191","fetchPqcStatus","createClient"];
console.log(need.map(n => `${n}:${typeof sdk[n]}`).join("  "));
const a = sdk.addressesFrom20(Buffer.from("96eca32a47c40c593e1630e849a02e86b1207503","hex"));
console.log(Object.keys(a));
console.log(a.native ?? a.qor ?? JSON.stringify(a).slice(0,200));
