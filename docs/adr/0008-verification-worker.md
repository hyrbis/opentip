# ADR 0008: payments are verified by a worker, not by client polling

Date: 2026-10-21. Status: accepted.

## Problem

The guest page polls `GET /api/intents/<id>` and every poll calls an indexer.
One guest costs one indexer request per poll. A thousand open guests exhaust
indexer rate limits and serverless function minutes. Late payments
(`unmatched` tips) cannot be seen at all, because nothing looks at a wallet
outside an intent.

## Decision

1. A separate process `apps/worker` runs a queue on pg-boss (Postgres only,
   no Redis).
2. The worker polls per recipient wallet, not per intent. One indexer call
   covers every open intent and every fee transfer of that wallet.
3. `ChainAdapter` gets `listIncoming(recipient, asset, since, ctx)`. Matching
   a transfer to an intent moves to `core` (`matchTransfers`). The old
   `verifyPayment` becomes a thin wrapper and is kept for tests.
4. The guest page polls only our database. `GET /api/intents/<id>` reads a
   row and never calls an indexer.
5. Indexer webhooks (Helius, Alchemy, TonAPI) replace polling later behind
   the same `listIncoming` call.

## Consequences

- Deploy: web on Vercel, worker on Fly or Railway, Postgres on Neon.
- `POST /api/intents` gets a rate limit per IP and a cap of open intents per
  recipient, because the tag space is 999 per wallet and asset.
- Unmatched transfers to a staff wallet become `tips` rows with
  `unmatched = true`, as ADR 0003 promised.
