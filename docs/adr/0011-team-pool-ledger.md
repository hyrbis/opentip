# ADR 0011: team pool is a staff row with a ledger of shares

Date: 2026-10-28. Status: accepted.

## Decision

A venue can enable a team pool. The pool is one staff row of kind `team`
(`staff.kind`, slug `team`, display name "Whole team"). A venue has one team
row at most.

The owner links the venue's pool wallet to the team row by TON Connect
`ton_proof`. The scheme is the same as for staff (ADR 0009). The venue, not
OpenTip, controls this wallet.

Guests tip the team at `/t/<venue>/team` like they tip a person. When the
worker confirms a tip to the team row, the server splits the tip amount with
`computeSplit` by the members' weights. It writes one row per member to
`pool_shares`. Each member sees their shares on `/me`.

A member is an active person with a weight above 0. The weight is
`staff.pool_share`, an integer from 0 to 100, default 1. The owner sets it at
`/admin/<venue>`.

The fee is never split. Payout is off-platform and is the venue's job.

## Reasons

- Non-custodial. OpenTip never receives or forwards the pool money (ADR 0001).
- No contract and no gas on top of the tip.
- The ledger is ready for an on-chain split later (ADR 0005 option 2).
- The guest flow, the worker and the QR cards work without a new code path.

## Consequences

- New enum `staff_kind`, new columns `staff.kind` and `staff.pool_share`,
  new table `pool_shares`.
- The team row has no Telegram account, so it gets no Telegram notification.
- A review of a team tip attaches to the team row.
- A tip to the team row with no members stays on the team row without shares.
- Shares use the weights at confirmation time. A later weight change does not
  rewrite old shares.
