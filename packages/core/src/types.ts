/** Chain identifiers. One id per network, not per chain family. */
export type ChainId =
  | "ton"
  | "tron"
  | "base"
  | "polygon"
  | "arbitrum"
  | "solana";

export type ChainFamily = "ton" | "tron" | "evm" | "solana";

/** A payable asset on one chain. `contract` is undefined for the native coin. */
export interface Asset {
  readonly chain: ChainId;
  readonly symbol: string;
  readonly decimals: number;
  readonly contract?: string;
  readonly stable: boolean;
}

/** Money is always a bigint in the asset's minor units. */
export interface Money {
  readonly asset: Asset;
  readonly minor: bigint;
}

export type IntentStatus = "pending" | "confirmed" | "expired" | "failed";

export interface PaymentIntent {
  readonly id: string;
  readonly venueId: string;
  readonly staffId: string;
  readonly recipient: string;
  readonly money: Money;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly status: IntentStatus;
  /** Amount tag for chains without a memo (1..999). Undefined on memo chains. */
  readonly tag?: number;
  /** Per-intent reference account for Solana Pay. Undefined on other chains. */
  readonly reference?: string;
  /** Service fee the guest agreed to pay on top, in the same asset (ADR 0007). Undefined when off. */
  readonly feeMinor?: bigint;
}

export interface Tip {
  readonly id: string;
  readonly intentId: string | null;
  readonly staffId: string;
  readonly money: Money;
  readonly txHash: string;
  readonly sender?: string;
  readonly confirmedAt: Date;
}
