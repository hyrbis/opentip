import type { Asset, ChainFamily, ChainId, PaymentIntent } from "@opentip/core";

/** What the guest page needs to render a payment: a deep link and a QR payload. */
export interface PaymentRequest {
  /** Wallet deep link (ton://, solana:, ethereum:). Undefined when the chain has no common scheme. */
  readonly uri?: string;
  /** String to encode into the QR. Equals `uri` when there is one, else the bare address. */
  readonly qrPayload: string;
  /** Exact amount the wallet will send, in minor units (may carry a tag). */
  readonly exactMinor: bigint;
  /** Memo the wallet will attach, if the chain supports one. */
  readonly memo?: string;
}

export type PaymentCheck =
  | { status: "pending" }
  | { status: "confirmed"; txHash: string; observedMinor: bigint; sender?: string }
  | { status: "failed"; reason: string };

export interface VerifyContext {
  /** Injected so adapters stay testable and indexer keys never reach the client. */
  fetch: typeof fetch;
  /** Only look at transfers after this time. */
  since: Date;
  apiKey?: string;
  /** JSON-RPC endpoint for chains that are verified through a node (EVM, Solana). */
  rpcUrl?: string;
  network?: "mainnet" | "testnet";
}

export interface ChainAdapter {
  readonly chain: ChainId;
  readonly family: ChainFamily;
  readonly displayName: string;
  readonly assets: readonly Asset[];
  /** Whether the chain can carry a per-payment reference (memo, comment or reference key). */
  readonly supportsMemo: boolean;

  /** Makes a fresh per-intent reference on chains that match by reference account (Solana Pay). */
  createReference?(): string;
  validateAddress(address: string): boolean;
  /** Normalize an address to the canonical form stored in the database. */
  normalizeAddress(address: string): string;
  buildPaymentRequest(intent: PaymentIntent): PaymentRequest;
  verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck>;
}
