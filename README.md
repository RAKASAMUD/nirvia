# Nirvia

**Escrow for AI-agent shopping: the merchant gets paid when the goods ship, and a contract, not a model, decides disputes.**

Built for **Build Before Q-Day** (QoreChain Developer Fest 2026), track **Post-Quantum AI Agents**.
Runs on QoreChain testnet `qorechain-diana` (EVM chain ID 9800) with testnet fUSD. No real money.

Links: [Demo video](TODO-video-url) · [Contracts](#proof-it-works) · [Attack evidence](docs/evidence/attacks.md) · [License](LICENSE)

## What it is

Nirvia lets a buyer hand a shopping task to an AI agent without handing over the money. The buyer signs a spending mandate with **ML-DSA-87**. The merchant signs a cart with ML-DSA-87. The escrow contract opens an order only when both signatures verify on chain (QoreChain `pqcVerify` precompile) and the cart fits the mandate. Funds stay in escrow until the merchant posts a signed ship claim. If the merchant does not ship, or ships late, the buyer is refunded and the merchant is fined from its bond.

What it deliberately does not do: no LLM sits on the money path, the agent never chooses who gets paid, and the system does not claim to prove delivery (see [Limits](#limits-and-roadmap)).

## Five minutes, if you are judging

1. Watch the [demo video](TODO-video-url) (3 minutes).
2. Open the [9 attack scenarios](#proof-it-works) table: each row is a testnet transaction that the contracts rejected.
3. Read the dispute rule: [`NirviaCourt.verdict`](contracts/src/NirviaCourt.sol#L81). Four lines, no AI, same inputs give the same result.
4. See where the money can go: [`NirviaEscrow.release`](contracts/src/NirviaEscrow.sol#L204) pays only `o.merchant`, which comes from the signed cart.
5. Check the [trust model](#architecture-and-trust-model) and the [limits](#limits-and-roadmap).

## The problem

- An agent that shops for you can be wrong, prompt-injected, or simply spend on the wrong merchant. With a plain wallet, the money is gone the moment it pays.
- Current agent-payment protocols (AP2 mandates, ACP, card-network agent programs, x402) authorize or carry the payment, but none of them holds funds until shipment or decides a dispute. Disputes fall back to card chargebacks.
- Mandates are long-lived signed authorizations. Signing them with a post-quantum scheme matters more for them than for a one-off transfer.

## What it does

- **Two signatures, checked on chain.** The buyer's mandate (budget, unit price, quantity, attributes, deadline, merchant allowlist, expiry, nonce) and the merchant's cart are both ML-DSA-87. `openOrder` verifies both through the `pqcVerify` precompile before any funds move.
- **The agent cannot pick the payee.** Escrow pays only the merchant named in the signed cart. The agent submits messages; it never passes a recipient or an amount.
- **Deterministic disputes.** One clause: "not shipped or shipped late". The court reads the ship claim and the deadline and settles in the same transaction. Buyer wins: refund, merchant fined 20 fUSD from its bond, 5 fUSD deposit returned. Buyer loses: deposit goes to the merchant.
- **Bonds on both sides.** Merchants and agents each stake at least 100 fUSD in the registry. An agent's open orders must stay covered by its bond (A6). A merchant that loses a dispute is fined from its bond.
- **Returns inside escrow.** The buyer requests a return with a signature from the mandate key. The merchant accepts or rejects within the return window. If the merchant stays silent, the buyer claims the refund.
- **Agent limits from the chain.** The UI relay sends `openOrder` from a registered, bonded agent EOA (the relayer wallet), and the escrow only accepts it from the agent named in the buyer's signed mandate. The `x/abstractaccount` allowlist rule was tested separately (A5) but is not on the UI relay path, because an abstract account cannot hold an ML-DSA key yet ([`docs/evidence/relay-pqc-research.md`](docs/evidence/relay-pqc-research.md)). Buyer EVM access goes through a narrow EVM window (target contracts, tx count, value cap, block lifetime).
- **Web app.** Buyer wizard (`/mandate`), merchant dashboard with orders grouped by action (`/dashboard`, opens after a registered merchant wallet connects; read-only guest view for the demo merchant; this is a UX gate, not a security boundary, since Registry data is public), and order page with timeline, dispute and return (`/order`).

**What works today:** contracts deployed and wired on `qorechain-diana`. Nine attack scenarios rejected on testnet. Both dispute outcomes and all three return paths ran on testnet (below), driven by a script that uses the same dispute and return helpers as the web UI. The web UI buttons for dispute and return are built but have not yet been clicked through end to end on testnet.

## Proof it works

### Deployed contracts (`qorechain-diana`, chain ID 9800)

| Contract | Address | Deploy tx |
|---|---|---|
| NirviaRegistry | `0x2F4f3950f43F3e0ce6ad96e3A1217407EC52238E` | [`0x307aa574…6089e`](https://explore.qore.network/tx/0x307aa5741d0024b006184e01989b9e418c9ce2f828012a19a15ad6bf0796089e) |
| NirviaEscrow | `0xC7bB9211262ed9140632701b726eB5D5FDD1Cd64` | [`0x6faff077…19de8f`](https://explore.qore.network/tx/0x6faff07706bc82e1088305b0f2d51de58faf54b80a1b6402b8507046a119de8f) |
| NirviaCourt | `0xcE9ba2d950d0F25270BF08A8484E568fF5cC6062` | [`0x8dffe55b…0fbcf3`](https://explore.qore.network/tx/0x8dffe55b2edb28b680ebc8f4ee0de4c829011da70f1105cd1b8b0fafff0fbcf3) |
| fUSD (official testnet token) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` | not ours |

On-chain parameters: `minBond` 100 fUSD, dispute deposit 5 fUSD, merchant fine 20 fUSD, dispute window 120 s, return window 600 s, withdraw delay 120 s. The short windows are demo values. Source: [`deployments/qorechain-diana.json`](deployments/qorechain-diana.json), [`docs/evidence/attacks.md`](docs/evidence/attacks.md).

### Transactions that prove the happy path

| What it proves | Tx | Block |
|---|---|---|
| Order opened: both ML-DSA-87 signatures verified on chain, 40 fUSD locked | [`0xd406b921…6df2c8`](https://explore.qore.network/tx/0xd406b92115a244e1eb40bc482442796184e30774559a13a5b590afe4506df2c8) | 10262940 |
| Merchant ship claim (ML-DSA-87 signed) accepted | [`0xc5c8135f…672097`](https://explore.qore.network/tx/0xc5c8135f9c9f1e19b86b0713d0ef776bd93fe607f39dd0a8264b931040672097) | 10262978 |
| Unshipped order refunded to the buyer after `shipBy` | [`0xa037690a…acfa4`](https://explore.qore.network/tx/0xa037690acf1793bb82632b87a6c586376455de237ee123cebe89fa0a862acfa4) | 10262976 |
| False dispute settled in one tx, deposit to merchant | [`0xf9d57c16…be1f9c`](https://explore.qore.network/tx/0xf9d57c16ff0178481b1c58ef74a021e75e7184f4ce74fa05d79a4692f8be1f9c) | 10262980 |

### Pilot merchant: Nusantara Motor

Nusantara Motor is a real motorcycle oil shop. In real life it takes payment by QRIS and it has no crypto wallet. For this pilot, the Nirvia team created its wallet and holds its keys on the shop's behalf (custodial). The shop does not sign with its own device yet. Payment is fUSD on testnet (no value), at a demo rate of 1 fUSD = Rp100,000. QRIS is not connected to Nirvia.

- Merchant wallet [`0xcd67Fbe8…C794A88D`](https://explore.qore.network/address/0xcd67Fbe80E631eD1dee12e19e6b3B7C5C794A88D) holds a registered ML-DSA-87 key, has a 100 fUSD bond, and is active in the Registry. Setup tx: [`registerMerchant`](https://explore.qore.network/tx/0x434fd1ecd90494334fc3a9dd651db0f0af8d1760d21f768bb8a67808cccfab18), block 11076833. Script: [`scripts/chain/setup-pilot-merchant.mjs`](scripts/chain/setup-pilot-merchant.mjs).
- Catalog: Oli Honda MPX2 (Rp70,000, shown as 0.70 fUSD), Oli Yamalube Matic (Rp65,000, shown as 0.65 fUSD), Oli Motul Matic 0.8L (Rp85,000, shown as 0.85 fUSD).
- One real order went through the full UI flow. The buyer typed "beliin oli yamalube matic, maksimal 1 fUSD, kirim dalam 3 hari". The LLM drafted the mandate and the agent picked Yamalube Matic. The burner wallet approved 0.65 fUSD, and the merchant signed the cart with ML-DSA-87 in the dashboard. The relay then opened **order 10**: [`0x8f6deea5…0e56397`](https://explore.qore.network/tx/0x8f6deea5073d366b669c728e902b8523cec58d21990508c0680982e830e56397), block 11080162, status *held in escrow*. Evidence: [`docs/evidence/merchant-pilot-chain.json`](docs/evidence/merchant-pilot-chain.json), screenshots `docs/screenshots/pilot-01…11.png`.

### Disputes and returns on testnet

Each order is 5 fUSD. Run by [`scripts/chain/evidence/dispute-return.mjs`](scripts/chain/evidence/dispute-return.mjs), which rebuilds the dispute evidence from chain with the same code as the UI ([`src/lib/chain/dispute.ts`](src/lib/chain/dispute.ts)). Full table with balances: [`docs/evidence/dispute-return.md`](docs/evidence/dispute-return.md).

| Scenario | What happened on chain | Key tx |
|---|---|---|
| D1: merchant never ships, buyer disputes after `shipBy` | Refund to buyer, merchant fined 20 fUSD (bond 100 to 80), deposit returned | [`0x98d52769…2857d`](https://explore.qore.network/tx/0x98d52769b9b9f737e75559dc9610e7dd3b20dab7f81a9b0d40a50c8b7c92857d) |
| D2: merchant ships on time, buyer disputes anyway | Dispute rejected, 5 fUSD deposit to merchant | [`0x7724d6a5…37b0d`](https://explore.qore.network/tx/0x7724d6a5aff2494ce538565cb8b843af292df29d6fd2cc618122e07d7c937b0d) |
| R1: buyer requests a return, merchant accepts | Refunded to buyer | [`0x2209ecfd…f7b636`](https://explore.qore.network/tx/0x2209ecfda217ab43626d8732ac121004705abe33aa04b2be08cadc057ef7b636) |
| R2: merchant rejects the return | Funds stay in escrow, released to merchant after the window | [`0x9258f4f4…467302`](https://explore.qore.network/tx/0x9258f4f420b637fda79bbad652f6158fc683d9e41dd55b0eca9003db86467302) |
| R3: merchant stays silent past the 600 s return window | Buyer claims the refund | [`0x0e694c86…687432`](https://explore.qore.network/tx/0x0e694c867817472aec041f1a6006a2ff6cac97d14d751ae6384e223460687432) |

### Nine attacks, rejected on testnet

Failed transactions were sent with explicit gas so they have a hash. Revert reasons were read from a simulation before sending.

| # | Attack | Rejected by | Result | Tx |
|---|---|---|---|---|
| A1 | Cart over the mandate budget (30 > 20) | Escrow `openOrder` | `ExceedsMaxTotal` | [`0xcbafa39c…c053a`](https://explore.qore.network/tx/0xcbafa39c3e48cc99bc3d945565624dc419b86a2cb2a382eafd161746a14c053a) |
| A2 | Merchant not registered | Escrow, cart signature check | `InvalidCartSignature` | [`0xadd16c8f…2ef1b`](https://explore.qore.network/tx/0xadd16c8f3af74890ced17b0e99d752fd15c22e7acc83eac32887b8b279e2ef1b) |
| A3 | Wrong attributes (size L vs M) | Escrow `openOrder` | `AttributeMismatch` | [`0x7fb0679c…f7f393`](https://explore.qore.network/tx/0x7fb0679c9bcf8fec5e502b72dc9e37e467cbe6501ce79e972544a29270f7f393) |
| A4 | Old cart reused / cart nonce reused | Escrow `openOrder` | `IntentMismatch` / `CartNonceUsed` | [`0x3e7d872a…a6d4`](https://explore.qore.network/tx/0x3e7d872a956d6647b38cdb5367b229429c7f5fa05daa2ecf9182f0ff5103a6d4), [`0xf4e12fb0…91c9b`](https://explore.qore.network/tx/0xf4e12fb07d9c20f8e473c23b80d1f84f30462cae66e1bb7ea12e39b049f91c9b) |
| A5 | Agent key calls a contract outside its allowlist | `x/abstractaccount` rule | `authenticator not permitted`, balance unchanged | [`docs/spike-verification.md`](docs/spike-verification.md) |
| A6 | Order exceeds the bond (40 + 70 > 100) | Escrow via Registry | `BondBelowRequired` (decoded by simulation) | [`0x1d94d11c…4da93`](https://explore.qore.network/tx/0x1d94d11cfb3326e2721f1a9d28bfaf0374b85a90ce34afce3b20c256c504da93) |
| A7 | Merchant does not ship, then asks for the funds | Escrow `release` | `NotShipped`, then refund | [`0xb694448a…efc25`](https://explore.qore.network/tx/0xb694448ab3a6cd7838312071f0a1e696a70af3d084aec4b40d12be2b408efc25) |
| A8 | False dispute against an on-time shipment | Court `openDispute` | rejected, deposit to merchant | [`0xf9d57c16…be1f9c`](https://explore.qore.network/tx/0xf9d57c16ff0178481b1c58ef74a021e75e7184f4ce74fa05d79a4692f8be1f9c) |
| A9 | Cart signed by a different key | Escrow `openOrder` | `InvalidCartSignature` | [`0x33d6b9ee…19b4`](https://explore.qore.network/tx/0x33d6b9eec91d9ad0381677588d9743ce5e96de747c1ce73491ef6ca80cfb19b4) |

A1–A4 and A6–A9 were sent by a registered agent EOA, because they test contract checks, which do not depend on the sender path. Full notes: [`docs/evidence/attacks.md`](docs/evidence/attacks.md), [`docs/evidence/attacks-status.md`](docs/evidence/attacks-status.md).

### Tests

| Suite | Result | Command |
|---|---|---|
| Foundry (contracts, 10 suites incl. fuzz on the verdict rule) | 106 passed, 0 failed | `cd contracts && forge test` |
| Vitest (signing, encoding, relay decisions, dispute and return helpers) | 183 passed, 28 files | `npx vitest run` |
| Full buyer flow on testnet through the UI (real LLM, burner approve, merchant-signed cart, relay `openOrder`, order read from chain). Order 9 held in escrow, 2 fUSD | 1 passed (`RUN_CHAIN_E2E=1`). Evidence: [`docs/evidence/full-flow-chain.json`](docs/evidence/full-flow-chain.json), screenshots `docs/screenshots/flow-*.png` | `RUN_CHAIN_E2E=1 npx playwright test e2e/full-flow-chain.spec.ts` |
| Playwright (UI, read-only chain) | 19 passed across the last runs (ui-screens 14, a9 2, no-secret-leak 1, merchant-cart 2); `burner-chain` spec not run | `npx playwright test` |

## Architecture and trust model

```mermaid
flowchart LR
  B[Buyer browser<br/>ML-DSA-87 key in IndexedDB] -- signed mandate --> A[Agent<br/>LLM parses request]
  M[Merchant<br/>ML-DSA-87 key] -- signed cart --> A
  A -- "openOrder(mandate, cart)<br/>sent by the bonded relayer EOA" --> E[NirviaEscrow]
  E -- pqcVerify precompile --> P[(QoreChain PQC)]
  E -- agent bond check --> R[NirviaRegistry]
  M -- signed ship claim --> E
  B -- openDispute --> C[NirviaCourt]
  C -- refund / slash bond --> E & R
  E -- release: only cart.merchant --> M
```

- **Funds** live in `NirviaEscrow` from `openOrder` until `release`, a refund, or a court decision. The deployer has one power: wiring the court address once (`setCourt` reverts if it is already set). No function lets the deployer move order funds.
- **The agent** can only submit signed messages. It cannot set the recipient or the amount, and its chain key is limited to `openOrder` on the escrow.
- **The LLM** turns a shopping request into a draft mandate. The draft is checked against a schema and shown to the buyer, who signs it. The LLM output is never trusted on chain.
- **The court** uses only on-chain facts: the ship claim hash, `shippedAt`, `shipBy`, and block time.
- **Keys:** buyer and merchant ML-DSA keys are created and stored in the browser and never sent to the server. The relay route handler holds only the relayer key (the registered agent EOA), from server env.

## QoreChain technology used

| Concern | QoreChain feature | File |
|---|---|---|
| Verify ML-DSA-87 signatures in contracts | `pqcVerify` precompile `0x…0a01` (typed call, return length checked) | [`contracts/src/PqcCall.sol`](contracts/src/PqcCall.sol#L13) |
| Merchant must have a proven PQC key | `pqcKeyStatus` precompile `0x…0a02` | [`contracts/src/NirviaRegistry.sol`](contracts/src/NirviaRegistry.sol#L10) |
| Only the agent named in the mandate can open the order, and it must be bonded in the Registry | `NirviaEscrow.openOrder` checks 1 and 5; relay sends from the registered relayer EOA | [`src/lib/relay/open-order.ts`](src/lib/relay/open-order.ts), [`scripts/chain/register-relayer-agent.mjs`](scripts/chain/register-relayer-agent.mjs). The `x/abstractaccount` allowlist (A5) is tested separately in [`scripts/chain/setup-agent.mjs`](scripts/chain/setup-agent.mjs) |
| Narrow EVM access for the buyer wallet | EVM window (`allowedTargets`, `maxTxs`, `maxValue`, `blocks`) | [`src/lib/chain/burner.ts`](src/lib/chain/burner.ts#L104) |
| Hybrid-signed Cosmos txs, PQC key registration | `@qorechain/sdk` 0.14.0 | [`src/lib/chain/burner.ts`](src/lib/chain/burner.ts), [`src/lib/chain/server.ts`](src/lib/chain/server.ts) |
| ML-DSA-87 signing in the browser | `@qorechain/qoresign` 0.1.0 | [`src/lib/pq/sign.ts`](src/lib/pq/sign.ts) |
| Settlement token | testnet fUSD | [`deployments/qorechain-diana.json`](deployments/qorechain-diana.json) |

## Judge's tour

| What | Where | Why it matters |
|---|---|---|
| 11 ordered checks before money moves | [`NirviaEscrow.openOrder`](contracts/src/NirviaEscrow.sol#L117) | Signatures, domain, expiry, nonce, bond, allowlist, budget, attributes, deadline |
| Merchant cart verified with the registry key | [`NirviaEscrow.sol#L146`](contracts/src/NirviaEscrow.sol#L146) | The agent cannot forge a merchant offer (A9) |
| Ship claim must be signed by the merchant | [`submitShipClaim`](contracts/src/NirviaEscrow.sol#L189) | Shipping time is the merchant's signed statement, backed by its bond |
| The whole dispute rule | [`NirviaCourt.verdict`](contracts/src/NirviaCourt.sol#L81) | Pure function, fuzz-tested, no AI |
| Dispute settles in the same tx | [`NirviaCourt.openDispute`](contracts/src/NirviaCourt.sol#L47) | No pending state, no arbiter |
| Slashing and bond coverage | [`NirviaRegistry.sol#L117`](contracts/src/NirviaRegistry.sol#L117) | The fine comes from the merchant at fault; agents cannot exceed their bond |
| Success is never assumed from "code 0" | [`src/lib/relay/classify.ts`](src/lib/relay/classify.ts#L8) | The relay requires EVM receipt status 1 and re-reads the order from the chain. A failed `MsgExecuteEVM` on QoreChain can still return code 0, which is why the classifier checks it |
| Dispute evidence rebuilt from chain and hash-checked | [`src/lib/chain/dispute.ts`](src/lib/chain/dispute.ts#L93) | The UI never sends bytes it has not matched to the escrow hashes |

## Run and test

Requirements: Node 22, npm, Foundry.

```bash
npm install
cp .env.example .env.local      # fill in contract addresses and your own keys; never commit it
npm run dev                     # http://localhost:3000

npx vitest run                  # unit tests
cd contracts && forge test      # contract tests
npx playwright test             # UI tests (chain-writing specs are skipped by default)
```

Contract addresses for `.env.local` are in [`deployments/qorechain-diana.json`](deployments/qorechain-diana.json). The LLM parser uses an OpenAI-compatible endpoint (`LLM_BASE_URL`, `LLM_MODEL`), with Groq as fallback. No CI is configured.

## How it maps to the track

The track asks for an autonomous agent whose spending and access limits are enforced on chain. The scoring rubric is not published, so this maps to the listed expectations.

- **Spending limits on chain:** mandate budget, unit price and quantity enforced in `openOrder` (A1, A3); open orders capped by bond (A6).
- **Access limits on chain:** agent authenticator allows one call on one contract (A5); buyer EVM window limited by target, tx count, value and lifetime.
- **Authenticated messaging:** mandate, cart, ship claim and return request are all ML-DSA-87 signed and verified by `pqcVerify` (A2, A9).
- **What happens when it goes wrong:** escrow, deterministic court and bond slashing ([Proof](#proof-it-works)).

## Limits and roadmap

- **The ship claim is the merchant's word.** It is signed and backed by the bond, but the contract does not prove that goods arrived. The court decides only objective facts: no claim, or a claim later than `shipBy`. Quality disputes ("wrong item") are out of scope.
- **A slash below the minimum bond is permanent.** A merchant fined below 100 fUSD is suspended, and `topUpBond` does not lift the suspension ([`NirviaRegistry.sol#L122`](contracts/src/NirviaRegistry.sol#L122), [`#L132`](contracts/src/NirviaRegistry.sol#L132)). The test merchant in D1 is now suspended for this reason. A reinstatement path is not built.
- **The agent's chain key is ed25519**, not post-quantum. Mandates, carts, ship claims and returns use ML-DSA-87.
- **Relayer is the agent.** The UI relay sends `openOrder` from the relayer EOA, registered as an agent in the Registry with a fUSD bond. It pays its own gas. The earlier design (a separate `x/abstractaccount` agent plus relayer) is not used by the UI.
- **Relay path is an EOA, not `x/abstractaccount`.** The relay UI uses a registered agent EOA (the relayer) because an abstract account cannot hold an ML-DSA key yet, so it cannot be registered as an agent. See [`docs/evidence/relay-pqc-research.md`](docs/evidence/relay-pqc-research.md). The A5 allowlist test still covers the abstract-account rule on its own.
- **Browser keys are not encrypted** (IndexedDB). Clearing site data loses them. The UI warns about this.
- **No real merchant pilot yet.** The merchant on testnet is a test account.
- **LLM eval is partial:** 17 of 30 parse cases attempted while the provider was busy; prompt-injection eval not run. See [`eval/results.md`](eval/results.md).
- **Demo timing values:** 120 s dispute window and 600 s return window are for the demo.

Roadmap, each with a "done when":
- [ ] Dispute and return clicked through end to end from the web UI on testnet (the contract paths are proven by script above). Done when the UI-sent tx hashes are recorded in `docs/evidence/`.
- [ ] `openOrder` through an `x/abstractaccount` agent. Blocked: the abstract account needs an ML-DSA key to register as an agent.
- [ ] One real merchant completes 5 orders. Done when the 5 order IDs and ship claims are on testnet.

## Team, AI use, license

| Member | Role |
|---|---|
| rakaSamud | Solo builder: product, contracts, app, design |

AI tools were used during development. See [`AI_USAGE.md`](AI_USAGE.md).

License: [MIT](LICENSE).
