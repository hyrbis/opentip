# ADR 0008: payments are verified by a worker, not by client polling

Date: 2026-10-21. Status: accepted.

## Problem

The guest page polls `GET /api/intents/<id>` and every poll calls an indexer.
One guest costs one indexer request per poll. A thousand open guests exhaust
indexer rate limits and serverless function minutes. Late payments
(`unmatched` tips) cannot be seen at all, because nothing looks at a wallet
outside an intent.

## Decision

1. A separate process `apps/worker` runs one sweep loop (default every 5 s).
   It is a plain loop, not a queue: one instance is enough for the pilot and
   there is no extra schema. pg-boss comes in when a second instance is needed.
2. The worker polls per recipient wallet, not per intent. One indexer call
   covers every open intent of that wallet. It also reads the treasury wallets
   and attaches `otp-fee:<id>` transfers to the tip they belong to.
3. `ChainAdapter` gets `listIncoming(recipient, asset, ctx)`. Matching a
   transfer to an intent moves to `core` (`matchTransfers`). `verifyPayment`
   is a thin wrapper over it and stays for tests and for chains that match
   by a per-intent reference (Solana Pay), which the worker checks one by one.
4. The guest page polls only our database. `GET /api/intents/<id>` reads a
   row and never calls an indexer.
5. Indexer webhooks (Helius, Alchemy, TonAPI) replace polling later behind
   the same `listIncoming` call.

## Consequences

- Deploy: web on Vercel, worker on Fly or Railway, Postgres on Neon.
- `POST /api/intents` gets a rate limit per client (10 per minute, in process
  memory) and a cap of 100 open intents per recipient, because the tag space
  is 999 per wallet and asset. A shared store replaces the in-memory counter
  once several web instances run.
- Unmatched transfers to a staff wallet become `tips` rows with
  `unmatched = true`, as ADR 0003 promised.
