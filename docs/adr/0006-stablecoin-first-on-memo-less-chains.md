# ADR 0006: stablecoins only on Tron and EVM, references on Solana

Date: 2026-10-22. Status: accepted.

## Context

ADR 0003 matches a payment to an intent by a memo where the chain has one and
by a tagged amount elsewhere. The first adapters after TON raised three
practical questions: which assets to support, how to generate the Solana Pay
reference, and what to show a guest on a chain with no wallet link scheme.

## Decisions

1. **Tron and EVM adapters accept token transfers only.** Tron: USDT TRC-20.
   Base: USDC. Native TRX and ETH are out of scope. Incoming native transfers
   are not visible through `eth_getLogs`, and TronGrid has no cheap query for
   incoming TRX by amount. Token transfers are events, so one indexed query
   finds them.
2. **The amount tag is picked by the web layer, not the adapter.** The API
   reads the tags of pending intents for the same recipient and asset
   (`listOpenTags`) and calls `pickFreeTag`. The adapter only applies the tag
   with `tagAmount`. Tags live in `payment_intents.tag`.
3. **Adapters that match by reference expose `createReference()`.** Solana
   returns a random 32-byte public key. Nothing signs with it. The web layer
   calls it when it creates the intent and stores it in
   `payment_intents.reference`.
4. **`PaymentRequest.uri` is optional.** Tron has no common wallet link, so the
   adapter returns the bare address as the QR payload. The guest page then
   shows the exact amount and the address with copy buttons. The same block
   appears on EVM, where the link exists but the amount carries a tag the
   guest must not round.
5. **Verification matches the tagged amount exactly.** A transfer of the
   untagged amount stays pending. This keeps two guests tipping the same
   person the same amount apart.

## Consequences

- EVM networks share one factory, `createEvmAdapter`. Polygon and Arbitrum
  are one call each once their USDC addresses and RPC URLs are added.
- The TON adapter and the Solana adapter report `supportsMemo: true`, so they
  never get a tag.
- A venue that wants native coins on Tron or EVM needs an indexer with
  internal-transfer support. That is a later decision.
