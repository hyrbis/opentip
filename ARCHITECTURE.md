# Architecture

## Modules

```
apps/web            Next.js app: guest flow, staff dashboard, venue admin, TMA shell
apps/worker         Sweep loop: watches wallets through indexers, confirms intents, records fees
packages/core       Domain model. No I/O, no framework. Fully unit-tested.
packages/chains     ChainAdapter interface + one adapter per chain family.
packages/db         Drizzle schema and migrations (Postgres).
```

Dependency direction: `web, worker -> db -> chains -> core`.
`core` depends on nothing.

## Domain model

- **Venue** — a cafe, bar or salon. Has a slug, a name and a list of staff.
- **Staff** — a person who receives tips. Signs in with Telegram. Has one or
  more **Wallets**, one per chain. A venue may have one staff row of kind `team` that holds the pool wallet.
- **PaymentIntent** — one attempt by a guest to tip. Fixes the recipient, the
  asset, the amount and a unique reference. Expires after 30 minutes.
- **Tip** — a confirmed on-chain payment matched to a PaymentIntent.
- **Review** — a 1–5 rating with optional text, one per confirmed PaymentIntent.
  Written by the guest after the tip, read by staff and the venue.
- **PoolShare** — one member's share of a tip that went to the venue's team pool. Ledger only: the venue pays out (see [ADR 0011](docs/adr/0011-team-pool-ledger.md)).

Money is always a `bigint` in the asset's minor units. Display formatting
happens at the edge.

## Payment lifecycle

```
guest opens /t/<venue>/<staff>
  -> picks asset + amount
  -> POST /api/intents            creates PaymentIntent (status: pending)
  -> adapter.buildPaymentRequest  returns deep link + QR payload
  -> guest pays from own wallet (deep link, QR, or TON Connect with tip + fee)
  -> page polls GET /api/intents/<id>, which reads the database only
  -> worker sweeps every few seconds: adapter.listIncoming per wallet,
     core.matchTransfers pairs transfers with intents
  -> on match: Tip is written, intent -> confirmed, page shows "received"
  -> on expiry without match: intent -> expired
  -> fee transfers to the treasury (`otp-fee:<id>`) are attached to the tip
  -> worker sends a Telegram message to the staff member (tips.notified_at)
```

The server never signs anything. Confirmation is read-only. See
[ADR 0007](docs/adr/0007-guest-paid-service-fee.md) for the fee and
[ADR 0008](docs/adr/0008-verification-worker.md) for the worker.

## How a payment is matched to an intent

Each chain family offers a different way to carry a reference. The adapter
hides the difference. Details in [ADR 0003](docs/adr/0003-payment-verification.md).

| Chain | Reference carrier |
| --- | --- |
| TON | text comment / jetton forward payload `otp:<intentId>` |
| Solana | Solana Pay `reference` public key, one per intent (`adapter.createReference()`) |
| EVM | no memo; match by recipient + token + exact amount with a unique micro-unit tag |
| Tron | same as EVM |

Tron and EVM accept token transfers only (USDT TRC-20, USDC). See
[ADR 0006](docs/adr/0006-stablecoin-first-on-memo-less-chains.md).

## Guest surface

The guest page is a plain web page first. It also works inside Telegram as a
Mini App, but it does not depend on Telegram. Reason: guests without Telegram
must be able to tip, and Telegram's payment rules for Mini Apps must not block
the core flow. See [ADR 0004](docs/adr/0004-web-first-guest-flow.md).

## Staff and venue surface

Staff sign in with Telegram (Login Widget on the web, `initData` inside the
Mini App). Wallet linking asks the wallet to sign a short message so the
address is proven, not typed.

## Out of scope on purpose

- Custody, escrow, fiat off-ramp, KYC. See [ADR 0001](docs/adr/0001-non-custodial.md).
- Smart contracts. A plain transfer is enough for a tip. A contract comes back
  only if team pools need on-chain splitting.
