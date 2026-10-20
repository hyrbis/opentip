# ADR 0001: OpenTip is non-custodial

Date: 2026-10-21. Status: accepted.

## Decision

Tips go directly from the guest's wallet to the staff member's wallet.
OpenTip stores no keys, holds no balances and never relays funds.

## Reasons

- Holding or relaying other people's money needs a licence in most
  jurisdictions (EU MiCA, Serbian Digital Assets Law). A side project must not
  cross that line.
- No custody means no hot wallet to secure and no payout queue to run.
- Guests trust the flow more when the recipient address is visible.

## Consequences

- The server only writes PaymentIntents and confirmed Tips. Confirmation is
  read-only through public indexers.
- Team pools cannot be split server-side (see ADR 0005). Either each guest
  tips one person, or the split happens on-chain.
- Fees are paid by the guest's wallet. Chains with high fees are a bad fit.
