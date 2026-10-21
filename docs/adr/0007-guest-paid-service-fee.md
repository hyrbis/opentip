# ADR 0007: revenue comes from an optional service fee paid by the guest

Date: 2026-10-21. Status: accepted.

## Decision

OpenTip earns a service fee the guest adds on top of the tip, as CloudTips
does. The staff member receives the full tip. The fee is a checkbox on the
guest page, on by default, and the guest can switch it off.

The fee is a second transfer inside the same signed transaction, sent to the
OpenTip treasury wallet of that chain. OpenTip never touches the tip itself.

| Rail | Fee possible in one signature | Phase |
| --- | --- | --- |
| TON via TON Connect (`messages[]`) | yes | 1 |
| Solana Pay transaction request | yes | 1 |
| TON via deep link / QR | no, fee skipped | - |
| EVM, Tron via deep link | no, needs a contract and `approve` | later |

Fee amount: `max(FEE_MIN, tip * FEE_BPS / 10000)`, computed in `core`
(`computeServiceFee`). Defaults: 5 % and 0.10 of the asset unit.

## Reasons

- The staff member sees the full amount. No "they take a cut" story.
- Guests of card-based tipping services already know this checkbox.
- No contract, no custody. A second message in a transaction the guest signs
  is still a plain transfer.
- A fee out of the tip would be the same engineering with a worse product.

## Consequences

- `payment_intents` and `tips` get `fee_minor`. Treasury addresses live in
  env per chain (`TREASURY_TON`, `TREASURY_SOLANA`, ...).
- Verification matches the tip transfer only. The fee transfer is recorded by
  the same worker when it sees it (ADR 0008).
- A venue subscription can come later on top. It is not needed for phase 1.
- Smart contracts stay out of scope until EVM and Tron fees or on-chain team
  pools (ADR 0005) justify one.
