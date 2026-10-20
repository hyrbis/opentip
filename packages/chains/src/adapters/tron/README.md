# Tron adapter (USDT TRC-20)

Planned, phase 2. Biggest stablecoin audience in the Balkans and CIS.

- Payment request: no universal URI scheme. Show the address + exact tagged
  amount, plus TronLink / Trust deep links where available.
- No memo. Match like EVM: recipient + USDT contract + tagged exact amount.
- Verification: TronGrid
  `/v1/accounts/<addr>/transactions/trc20?only_to=true&min_timestamp=...`.
- Address validation: base58check, prefix `T`, 34 chars.
