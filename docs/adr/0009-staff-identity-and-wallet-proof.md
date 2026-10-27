# ADR 0009: staff sign in with Telegram and prove wallets by signature

Date: 2026-10-21. Status: accepted.

## Decision

Staff identity comes from the Telegram Login Widget. The server checks the
widget hash with the bot token. It stores no passwords.

The venue gives each staff row an invite code (`staff.invite_code`). The staff
member opens `/join/<code>` and signs in with Telegram. The server then binds
the Telegram account to that row. Later sign-ins find the row by Telegram id.

The session is a stateless cookie: a JSON payload plus an HMAC-SHA256 tag with
`SESSION_SECRET`. It expires after 30 days. There is no session table.

A staff member links a TON wallet through TON Connect `ton_proof`. The server
issues a signed, short-lived payload. The wallet signs it. The TON adapter
checks the domain, the age, the payload, the state init, the public key and
the signature (`verifyOwnershipProof`). Only then the address is stored, with
`verified_at`.

## Reasons

- No password store and no password reset flow.
- Wallets are proven, not typed. A typo or a swapped address cannot redirect tips.
- No new infrastructure: no session store, no auth service, no new dependency
  in the web app.
- Proof checks live in the adapter, so each chain keeps its own rules (ADR 0002).

## Consequences

- New env variable `SESSION_SECRET`. It signs cookies and proof payloads.
- New column `staff.invite_code`, unique, nullable.
- A leaked `SESSION_SECRET` lets anyone forge sessions. Rotate it to sign everyone out.
- Other chains need their own proof scheme later: SIWE for EVM, a signed
  message for Solana, TIP-191 for Tron. Until then their wallets come from the venue.
- Sign-in inside the Mini App (`initData`) is a separate step.
