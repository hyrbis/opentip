# ADR 0004: the guest flow is a web page first, a Mini App second

Date: 2026-10-21. Status: accepted.

## Decision

The guest page works in any mobile browser. Inside Telegram it adapts to the
Mini App shell, but it does not require Telegram.

## Reasons

- A guest in a cafe may not have Telegram. A QR code must open in the camera
  app and work.
- Telegram requires Telegram Stars for digital goods and services sold inside
  Mini Apps. Tips for real-world service to a real person are a different
  case, but the rule must not become a dependency of the core flow.
- Wallets outside Telegram (Tonkeeper, Phantom, MetaMask, Trust) open from
  deep links and QR codes without any Telegram involvement.

## Consequences

- Staff sign-in uses Telegram because staff need an identity and a chat for
  notifications. Guests stay anonymous.
- TON Connect is used on the web page as well, so a desktop guest can scan a
  QR from the wallet app.
