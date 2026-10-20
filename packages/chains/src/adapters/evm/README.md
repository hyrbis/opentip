# EVM adapter (Base, Polygon, Arbitrum)

Planned, phase 2. See ADR 0002 and ADR 0003.

- Payment request: EIP-681 URI
  `ethereum:<token>@<chainId>/transfer?address=<to>&uint256=<amount>`.
- No memo. Match by recipient + token + tagged exact amount (`tagAmount` in core).
  The tag must be unique among open intents for the same recipient and token.
- Verification: `eth_getLogs` for ERC-20 `Transfer(to == recipient)` since the
  intent block, via Alchemy or a public RPC.
- Address validation: EIP-55 checksum via `viem`.
