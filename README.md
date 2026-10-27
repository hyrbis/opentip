# OpenTip

Non-custodial crypto tipping for service staff. A guest scans a QR code on the
table, picks a waiter or barista, chooses an amount and pays in a stablecoin
straight to that person's own wallet. OpenTip never holds the money.

> Status: early scaffold. Nothing is deployed yet. See [docs/roadmap.md](docs/roadmap.md).

## Why

- Card-based tipping services (CloudTips, netmonet, Tips.am) take a cut, need a
  local bank account and do not work for staff who get paid in crypto.
- Existing crypto "tip jars" are a wallet address on a page. No staff list, no
  venue, no confirmation screen, no history.
- Stablecoins on cheap chains (USDT on TON and Tron, USDC on Base and Solana)
  make a 2 EUR tip practical.

## How it works

1. **Venue** registers, adds staff, prints QR cards (one per table or one per person).
2. **Staff** signs in with Telegram, links one or more wallets, gets a personal
   link and QR code and sees their tip history.
3. **Guest** opens the link in any browser or inside Telegram, picks a person
   and an amount, pays from their wallet. The page waits for the on-chain
   confirmation and shows "received".

The server only stores profiles, wallet addresses and payment intents. A
worker watches public indexers to confirm payments. It has no keys and no
balances. OpenTip earns an optional service fee the guest adds on top of the
tip; the staff member always receives the full tip.

## Chains

Chains are plug-ins behind one `ChainAdapter` interface
([packages/chains](packages/chains)). Each adapter knows how to build a
payment request (deep link + QR payload), validate an address and confirm a
payment through an indexer.

| Chain | Assets | Status |
| --- | --- | --- |
| TON | USDT, TON | done, comment `otp:<id>` |
| Tron | USDT (TRC-20) | done, tagged amount |
| Base | USDC | done, tagged amount, EIP-681 link |
| Polygon / Arbitrum | USDC | one `createEvmAdapter` call away |
| Solana | USDC, SOL | done, Solana Pay reference |

## Stack

- `apps/web` — Next.js 16, React 19, Tailwind 4. Guest pages, staff dashboard,
  venue admin and the Telegram Mini App shell.
- `apps/worker` — one process that watches wallets through public indexers,
  confirms payments and records service fees.
- `packages/core` — domain model: money, payment intents, tip splitting. Pure
  TypeScript, no framework.
- `packages/chains` — `ChainAdapter` interface, registry and adapters.
- `packages/db` — Drizzle ORM schema for Postgres.

## Development

```bash
pnpm install
cp .env.example .env   # set DATABASE_URL and SEED_TON_ADDRESS
pnpm db:migrate        # create tables
pnpm db:seed           # demo venue and staff, prints the guest URL
pnpm dev               # web app on http://localhost:3000 plus the worker
pnpm check             # typecheck + lint + tests
```

Open the guest URL that `pnpm db:seed` prints.
The seed prints three links: the guest page, the staff join link and the venue claim link.

Node 22 and pnpm 10 are required.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — modules, data flow, payment lifecycle.
- [docs/adr](docs/adr) — decisions and the reasons behind them.
- [docs/roadmap.md](docs/roadmap.md) — MVP scope and what comes after.

## License

MIT
