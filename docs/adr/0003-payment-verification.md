# ADR 0003: how a payment is matched to an intent

Date: 2026-10-21. Status: accepted.

## Problem

The server never sees the transaction before it is sent. It must find the
guest's payment among all incoming transfers to the staff wallet and match it
to one PaymentIntent.

## Decision

Each adapter picks the strongest reference carrier its chain offers:

| Chain | Carrier | Match rule |
| --- | --- | --- |
| TON | text comment / jetton `forward_payload` = `otp:<intentId>` | comment equals, amount >= intent amount |
| Solana | Solana Pay `reference` account, a fresh keypair public key per intent | transaction contains the reference account |
| EVM, Tron | none | recipient + token + amount == tagged amount, within the intent window |

For chains without a memo the intent amount gets a unique tag in the last
three minor units (for USDC with 6 decimals: 5.000000 becomes 5.000417). The
tag is unique among open intents for the same recipient and token. The guest
sees the rounded amount, the wallet sends the exact one.

Intents expire after 30 minutes. Late payments are still recorded as Tips, but
flagged `unmatched` for the staff member to see.

## Reasons

- Memo-based matching is exact and cheap where the chain supports it.
- The amount tag is the standard trick of crypto payment processors for
  memo-less chains. It fails only if two guests tip the same person the same
  tagged amount in the same window, which the uniqueness check prevents.
- Polling public indexers (TonAPI, Helius, Alchemy, TronGrid) needs no
  infrastructure. Webhooks can replace polling later behind the same
  `verifyPayment` call.

## Consequences

- The intent id must be short and URL-safe. Use 12 chars of base58.
- Indexer access is a server-side concern. Keys never reach the browser.
