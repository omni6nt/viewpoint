# ViewPoint — TrustBonding Intelligence release candidate

Baseline: `a528344` on `viewpoint-v1`. Read-only React/Vite application, viem, chain 1155. No wallet writes, secrets, paid AI or new packages.

## What the candidate adds

- Batch 6: previous-epoch entitlement, recorded claimed amount, deadline, local countdown, 48-hour warning, pause status, three closed reward epochs. Amounts are contract readings at the wallet block, not a simulation of a claim. Closed estimates are not archival evidence. Previous claim status takes precedence over a nonzero recomputed entitlement.
- Batch 7: paginated epoch explorer, scheduled vs adjusted emissions, system utilization, claimed rewards, epoch-end weight, closed-epoch unclaimed and reclaimed emissions, implied amount-weighted remaining lock. Rows and pages use one pinned block until explicitly refreshed. The current epoch weight is a projection. The explorer shows per-epoch unreclaimed amounts, not an all-history burnable total.
- Batch 8: local, bounded Deposit/Withdraw event cache and end-block account snapshot experiment. Confirmed-block offset is a heuristic, not proof of finality. The script samples up to 25 observed accounts, not all holders. No service, full backfill, database, API, supply reconstruction or production SLA is claimed.
- Batch 9: this evidence checklist and grant outline. Do not submit or claim completion without the actual evidence.

## Acceptance gate (record actual observations)

1. All existing 54 tests and candidate tests pass; build and lint complete. Record exact version and warnings.
2. Public test wallet `0xea017a4de6f7dabb442094caf83883720261e023`: compare previous claim, deadline and pause with the contract. Test a wallet with a positive outstanding entitlement and a wallet with a recorded claim, if available; otherwise mark those live cases unverified. Test clear/switch and stale epoch behavior. Do not execute a claim.
3. Load latest epoch history; open a closed row; compare scheduled, adjusted, claimed, unclaimed and reclaimed amounts against the same RPC block. Navigate older/newer; confirm no future epochs and same block across pages. Confirm unknown amounts display unavailable; exercise offline/error recovery. Check mobile layout and keyboard operation.
4. Run `node scripts/viewpoint-index.mjs 1000` from repository root. If no events are found, report zero observed events in the sampled interval only; retry with 10000 blocks. If RPC denies historical reads, report that limitation. Record block range, hashes, counts, path and read results. No proof of full supply parity yet.
5. Re-run regression checks for dashboard, calculator, wallet and utilization assistant. Verify `git diff --check` and explicitly stage only candidate files. No automatic push or deploy.

## Data and infrastructure roadmap

Stage A: confirm deployed proxy and implementation versions across block ranges, earliest deployment block, archival read and log availability, and event completeness. Stage B: versioned event ingestion, deterministic state replay, expiry/decay and emergency unlock handling; checkpoints and reorg rollback; compare reconstructed locked amount and decaying veTRUST with contract totals at multiple blocks. Stage C: persist in an indexed store, expose versioned read-only API, monitoring and recovery; independently audit before production.

Potential API after feasibility: `/v1/network/snapshot?block=...`, `/v1/positions/{address}?block=...`, `/v1/events?from=...&to=...`. These are design proposals, not running endpoints.

## Grant application draft — not submitted

Problem: protocol participants need understandable, reproducible TrustBonding reward and activity data. A comprehensive historical veTRUST cache/index is a distinct infrastructure gap reported in prior ecosystem discussion; confirm present status with the team before submission.

Proposed solution: maintain ViewPoint as a public read-only intelligence interface and build a verified, version-aware veTRUST event and snapshot index. Separate observed contract facts from projections and missing information.

Evidence to attach: working deployment URL after owner approval, source commit, real wallet/epoch comparisons, bounded indexer run evidence, reproducible test logs, architecture and remaining limitations. No fabricated usage metrics, partner endorsement, awards or production coverage.

Milestones: (1) archival feasibility and event schema; (2) complete replay and sampled on-chain parity; (3) versioned query service and public documentation; (4) operational monitoring and open integration examples. Funding request and cost breakdown remain owner decisions after measured RPC/storage requirements. Do not imply the grant is guaranteed.

## References

- https://www.docs.intuition.systems/docs/contracts/trust-bonding
- https://www.docs.intuition.systems/docs/contracts/emissions
- https://github.com/0xIntuition/intuition-contracts-v2/blob/82cfcdb832c100fd2e53ee3f474289ae14cc6020/src/protocol/emissions/TrustBonding.sol
- https://github.com/0xIntuition/intuition-contracts-v2/blob/82cfcdb832c100fd2e53ee3f474289ae14cc6020/src/external/curve/VotingEscrow.sol

Protocol source was inspected, but deployed implementation parity, live integration and independent hosted acceptance are pending. The pre-existing calculator parity, lint warnings and bundle-size warning remain tracked separately.
