import type { Asset, ChainFamily, ChainId, IncomingTransfer, PaymentIntent } from "@opentip/core";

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

/** Settings for building a wallet transaction. Keys stay server-side, as in VerifyContext. */
export interface BuildContext {
  fetch: typeof fetch;
  /** Address of the guest's wallet, known after the wallet connects. */
  sender: string;
  /** OpenTip treasury for this chain. The fee message is skipped when undefined. */
  treasury?: string;
  apiKey?: string;
  network?: "mainnet" | "testnet";
  now?: Date;
}

/** A multi-message transaction the guest signs in a connected wallet (TON Connect). */
export interface WalletTransaction {
  readonly kind: "ton-connect";
  /** Unix seconds after which the wallet must refuse to sign. */
  readonly validUntil: number;
  readonly messages: ReadonlyArray<{
    readonly address: string;
    /** Native coin amount in minor units, as a decimal string. */
    readonly amount: string;
    /** Base64 BOC of the message body, if any. */
    readonly payload?: string;
  }>;
}

/** Proof that the user controls an address, as the wallet returns it (TON Connect `ton_proof`). */
export interface OwnershipProof {
  readonly address: string;
  readonly publicKey: string;
  readonly walletStateInit: string;
  readonly proof: {
    readonly timestamp: number;
    readonly domain: { readonly lengthBytes: number; readonly value: string };
    readonly signature: string;
    readonly payload: string;
  };
}

export interface ProofContext {
  /** Host the wallet signed for, e.g. "opentip.app". Must equal proof.domain.value. */
  domain: string;
  /** Returns true when the payload was issued by us and is still fresh. */
  acceptPayload: (payload: string) => boolean;
  now?: Date;
}

export type OwnershipCheck = { ok: true; address: string } | { ok: false; reason: string };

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
  /**
   * Builds the tip transfer plus the service fee transfer as one transaction for a
   * connected wallet. Only chains whose wallets sign several messages at once implement it.
   */
  buildWalletTransaction?(intent: PaymentIntent, ctx: BuildContext): Promise<WalletTransaction>;
  /**
   * Lists confirmed incoming transfers of one asset to one recipient since `ctx.since`,
   * newest first. One call serves every open intent of that wallet (ADR 0008).
   * Throws when the indexer fails. Chains that match by a per-intent reference
   * (Solana Pay) do not implement it and are verified one intent at a time.
   */
  listIncoming?(recipient: string, asset: Asset, ctx: VerifyContext): Promise<IncomingTransfer[]>;
  verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck>;
  /**
   * Checks that the user controls an address by a signed proof from the wallet.
   * On success returns the normalized address. Chains without a proof scheme do not implement it.
   */
  verifyOwnershipProof?(input: OwnershipProof, ctx: ProofContext): Promise<OwnershipCheck>;
}
