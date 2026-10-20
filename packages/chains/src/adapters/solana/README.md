# Solana adapter

Planned, phase 2. See ADR 0002 and ADR 0003.

- Payment request: Solana Pay transfer request URL
  `solana:<recipient>?amount=<decimal>&spl-token=<USDC mint>&reference=<pubkey>&label=...`.
- Reference: a fresh keypair public key per intent, stored next to the intent.
- Verification: `getSignaturesForAddress(reference)`, then `getTransaction`, then
  validate recipient, mint and amount. `@solana/pay` ships `findReference` and
  `validateTransfer` for exactly this.
