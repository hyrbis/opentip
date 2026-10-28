# ADR 0005: team pools are phase 2 and stay non-custodial

Date: 2026-10-21. Status: accepted, implemented by ADR 0011.

## Problem

Many venues split tips across the shift. A guest wants to tip "the team", not
one person. Without custody the server cannot receive and redistribute.

## Options

1. **One recipient per intent, pool on paper.** The guest tips the venue's
   pool wallet (a wallet the venue controls). OpenTip records the split and
   shows each person their share. Payout is the venue's job.
2. **On-chain split contract.** A small contract per venue receives a transfer
   and forwards shares by weights. Non-custodial, but one contract per chain
   and gas on every tip.
3. **Guest-side fan-out.** The guest wallet sends N transfers. Bad UX, N fees.

## Leaning

Option 1 for phase 2. It keeps the product non-custodial (the venue, not
OpenTip, controls the pool wallet) and needs no contracts. Option 2 can come
later for TON only, where fees are low.

`core` already exposes `computeSplit` with largest-remainder rounding so the
ledger math is ready for either option.
