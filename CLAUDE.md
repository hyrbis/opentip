# OpenTip — notes for coding agents

Read `README.md`, `ARCHITECTURE.md` and `docs/adr/*` before changing anything.

## Rules

- Non-custodial, always. No code may hold keys, sign transfers or relay funds.
- Money is `bigint` in minor units (`@opentip/core` `Money`). Never use `number`
  for amounts.
- Chain code lives only in `packages/chains/src/adapters/<chain>/`. The web app
  talks to chains through `getAdapter(chain)` from `@opentip/chains`.
- Every adapter ships a contract test: fixed intent in, deep link and QR
  payload out, plus a mocked `verifyPayment` happy path and a pending path.
- Indexer keys stay server-side. Adapters receive `fetch` through
  `VerifyContext`, never import a global one.
- New decisions go to `docs/adr/NNNN-slug.md`. Keep them short.

## Git

- Remote: `https://github.com/hyrbis/opentip`. Push to `main` is allowed.
- Use Conventional Commits: `type(scope): subject`. Types: `feat`, `fix`,
  `docs`, `chore`, `refactor`, `test`, `ci`, `build`. Scope is optional
  (`web`, `core`, `chains`, `db`).
- Subject in imperative mood, lower case, no trailing period, max 72 chars.
- Do not mention AI tools or AI collaboration in commits or PRs. No
  `Co-Authored-By` lines for AI agents, no "Generated with" footers.

## Commands

```bash
pnpm install
pnpm check                      # typecheck + lint + test, same as CI
pnpm --filter @opentip/web dev  # http://localhost:3000
```

## Layout

- `apps/web` — Next.js 16 (App Router, Tailwind 4).
- `apps/worker` — sweep loop that confirms payments (ADR 0008). The web app never calls an indexer.
- `packages/core` — pure domain logic, vitest.
- `packages/chains` — `ChainAdapter`, registry, adapters: TON, Tron (USDT), Base (USDC, EVM factory), Solana (Solana Pay).
- `packages/db` — Drizzle schema for Postgres.
