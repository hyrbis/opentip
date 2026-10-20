# ADR 0002: chains are plug-ins behind one interface

Date: 2026-10-21. Status: accepted.

## Decision

Every supported chain implements `ChainAdapter` from `@opentip/chains`:

- `validateAddress(address)` and `normalizeAddress(address)`
- `buildPaymentRequest(intent)` returns a wallet deep link and a QR payload
- `verifyPayment(intent, ctx)` queries an indexer and returns a status

The web app and the domain model never import a chain SDK directly.

## Reasons

- The product is "tips for staff", not "tips on TON". Venues in different
  cities use different stablecoin rails: USDT on TON and Tron in the Balkans
  and CIS, USDC on Base and Solana elsewhere.
- One interface keeps the guest page and the data model identical for every
  chain. Adding a chain is one folder and one registry entry.
- TON is the first adapter because the author has shipped Telegram Mini Apps
  and because Telegram wallets make the guest flow short.

## Consequences

- Chain-specific features (TON Connect UI, Solana Pay) live inside the
  adapter or in a small chain-specific UI component that the adapter names.
- Every adapter needs a contract test: given a fixed intent, the deep link
  and QR payload must match a snapshot.
