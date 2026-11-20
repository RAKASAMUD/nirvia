# AI use in Nirvia

This file describes how AI tools were used while building Nirvia, what they produced, and what the human builder decided and checked. It does not claim more than the repository and the evidence show.

## Workflow

- **Builder (human):** rakaSamud. Sets the product scope in `PRD.md`, makes product and design decisions, reviews every change, and approves every commit and push. Nothing is pushed without that approval.
- **Coordinator (Claude, Claude Code):** breaks work into tasks and dispatches them.
- **Workers (Claude Haiku 5.5, via Orca):** each worker gets one scoped task (for example, a chain script or a test), works in the repo, and reports back with the files changed and the verification it ran. Workers do not push and do not open PRs.
- **Design:** UI screens were drafted in Pencil, then implemented in Next.js. The design rules are written down in the repo (60-30-10 colour, one font family, contrast checks).
- **Project rules** live in `CLAUDE.md` and in the skills under `.claude/skills/`. They include: no secrets committed, no commit or push without approval, no AI attribution lines in commits or PR text, and no LLM in the verdict path.

## What AI produced

- Solidity contracts and Foundry tests in `contracts/` (reviewed against `PRD.md`).
- Next.js route handlers and UI components, and their vitest and Playwright tests.
- Chain helper scripts under `scripts/chain/`, including the testnet attack and evidence scripts.
- Drafts of documentation and evidence write-ups under `docs/`.

Each of these went through the human review and approval loop above. Tests were run before claims were made, and failing results were reported as failing.

## Where AI was wrong and was caught

- The dispute and return evidence run (`docs/evidence/dispute-return.md`) first read the dispute verdict as `null` even though the on-chain event existed. The cause was a stale RPC head. A test was written first, failed, then the fix made it pass. The run was then re-read without sending new transactions. Details are in the evidence file.

## What the human decided

- Scope and product rules (for example, dispute decisions are made by fixed contract logic, not by a model).
- Which transactions to send on testnet, and with which wallet roles.
- Accepting or rejecting each commit.

## Limits

- Model output is not treated as proof. Claims in this repo are tied to test output, transaction hashes, or block numbers.
- Testnet tokens (fUSD) have no value. No real money is involved.
