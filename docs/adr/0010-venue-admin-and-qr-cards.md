# ADR 0010: venue owners claim venues with Telegram and print QR cards as PDF

Date: 2026-10-28. Status: accepted.

## Decision

A venue owner is a Telegram account. Each venue has a claim code
(`venues.claim_code`). The owner opens `/claim/<code>` and signs in with
Telegram. The server then stores the account in `venues.owner_telegram_id`.
A venue has one owner for now.

The owner creates staff rows at `/admin/<venue>`. Each new row gets an invite
code. Staff claim their profile through the join link (ADR 0009). The owner
can renew an invite and can deactivate or activate a staff member.

The session keeps the Telegram id and an optional staff id. An owner without
a staff profile has a session with no staff id.

The server renders the QR cards as an A4 PDF with `pdf-lib`: six cards per
page, one card per active staff member.

## Reasons

- Same sign-in for owners and staff. No password store.
- A claim code needs no sign-up form and no approval flow.
- A server-rendered PDF prints the same in every browser.
- `pdf-lib` is pure JavaScript. It runs in the Node runtime without native builds.

## Consequences

- New columns `venues.owner_telegram_id` and `venues.claim_code`.
- The standard PDF fonts cover WinAnsi only. The cards transliterate names to
  Latin, so Cyrillic names print as Latin. A bundled Unicode font is a later step.
- More owners per venue need a separate table later.
