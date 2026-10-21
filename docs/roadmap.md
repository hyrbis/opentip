# Roadmap

## MVP (target: one week of evenings)

- [x] Monorepo scaffold, CI, docs
- [x] `core`: money, PaymentIntent, split with largest-remainder rounding, tests
- [x] `chains`: adapter interface, registry, TON adapter (USDT jetton + TON)
- [x] `db`: schema for venues, staff, wallets, intents, tips
- [x] Guest page `/t/<venue>/<staff>`: amount presets, asset switch, QR + deep link,
      confirmation polling
- [ ] Staff sign-in with Telegram, wallet linking by signature, tip history
- [ ] Venue admin: staff list, printable QR cards (PDF)
- [ ] Deploy to Vercel + Neon, demo venue with testnet wallets
- [ ] README with GIF and architecture diagram

## Phase 2

- [x] Tron adapter (USDT TRC-20) — biggest stablecoin audience
- [x] EVM adapter (Base USDC) and Solana adapter (Solana Pay)
- [x] Service fee paid by the guest (ADR 0007): TON Connect multi-message
- [ ] Service fee on Solana Pay through a transaction request
- [x] Verification worker (ADR 0008), rate limit on intents
- [ ] Polygon and Arbitrum through `createEvmAdapter`
- [ ] Team pool: tip "the whole team", split by shift weights
- [ ] Guest review together with the tip (1–5 stars + text)
- [ ] Telegram notifications to staff on each confirmed tip

## Phase 3 (if there is traction)

- [ ] Venue dashboard with charts (D3): tips per day, per person, per table
- [ ] Multi-language guest page (EN, SR, RU)
- [ ] Hosted version with venue onboarding
