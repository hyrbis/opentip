import { Address, beginCell, type Cell } from "@ton/core";
import {
  feeMemo,
  intentMemo,
  matchTransfers,
  type Asset,
  type IncomingTransfer,
  type PaymentIntent,
} from "@opentip/core";
import type {
  BuildContext,
  ChainAdapter,
  PaymentCheck,
  PaymentRequest,
  VerifyContext,
  WalletTransaction,
} from "../../adapter";
import { verifyTonProof } from "./proof";

/** Tether USD jetton master on TON mainnet. */
export const USDT_JETTON_MASTER = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs";

export const TON_ASSETS: readonly Asset[] = [
  { chain: "ton", symbol: "USDT", decimals: 6, contract: USDT_JETTON_MASTER, stable: true },
  { chain: "ton", symbol: "TON", decimals: 9, stable: false },
];

function toUserFriendly(address: string): string {
  return Address.parse(address).toString({ bounceable: false, urlSafe: true });
}

/**
 * Builds a `ton://transfer` link. Wallets (Tonkeeper, @wallet, MyTonWallet) open it
 * with the recipient, amount and comment pre-filled.
 * For jettons the `jetton` param names the jetton master; `amount` is then the
 * jetton amount in minor units and the wallet adds the gas itself.
 */
function buildPaymentRequest(intent: PaymentIntent): PaymentRequest {
  const { asset, minor } = intent.money;
  const memo = intentMemo(intent);
  const params = new URLSearchParams({ amount: minor.toString(), text: memo });
  if (asset.contract) params.set("jetton", asset.contract);
  const uri = `ton://transfer/${toUserFriendly(intent.recipient)}?${params.toString()}`;
  return { uri, qrPayload: uri, exactMinor: minor, memo };
}

/** TEP-74 jetton transfer op code. */
const JETTON_TRANSFER_OP = 0x0f8a7ea5;
/** Gas attached to each jetton transfer message. The wallet returns the unused part. */
const JETTON_GAS_NANO = 50_000_000n;
/** Forwarded to the recipient's jetton wallet so it emits a transfer notification with the comment. */
const JETTON_FORWARD_NANO = 1n;
/** How long a signed transaction stays valid. Wallets refuse longer windows. */
const TX_VALIDITY_SECONDS = 5 * 60;

function tonApiBase(network: BuildContext["network"]): string {
  return network === "testnet" ? "https://testnet.tonapi.io" : "https://tonapi.io";
}

function commentCell(text: string): Cell {
  return beginCell().storeUint(0, 32).storeStringTail(text).endCell();
}

function jettonTransferBody(amount: bigint, to: Address, responseTo: Address, comment: string): Cell {
  return beginCell()
    .storeUint(JETTON_TRANSFER_OP, 32)
    .storeUint(0, 64)
    .storeCoins(amount)
    .storeAddress(to)
    .storeAddress(responseTo)
    .storeBit(false)
    .storeCoins(JETTON_FORWARD_NANO)
    .storeBit(true)
    .storeRef(commentCell(comment))
    .endCell();
}

/** Resolves the sender's jetton wallet through the jetton master's `get_wallet_address`. */
async function jettonWalletOf(master: string, owner: Address, ctx: BuildContext): Promise<Address> {
  const url =
    `${tonApiBase(ctx.network)}/v2/blockchain/accounts/${Address.parse(master).toRawString()}` +
    `/methods/get_wallet_address?args=${owner.toRawString()}`;
  const headers: Record<string, string> = ctx.apiKey ? { Authorization: `Bearer ${ctx.apiKey}` } : {};
  const res = await ctx.fetch(url, { headers });
  if (!res.ok) throw new Error(`tonapi get_wallet_address ${res.status}`);
  const data = (await res.json()) as { decoded?: { jetton_wallet_address?: string } };
  const address = data.decoded?.jetton_wallet_address;
  if (!address) throw new Error("tonapi get_wallet_address: no address in response");
  return Address.parse(address);
}

/**
 * Tip plus service fee as one TON Connect transaction (ADR 0007). Native TON sends two
 * plain transfers. Jettons send two TEP-74 transfers from the guest's jetton wallet.
 */
async function buildWalletTransaction(intent: PaymentIntent, ctx: BuildContext): Promise<WalletTransaction> {
  const { asset, minor } = intent.money;
  const sender = Address.parse(ctx.sender);
  const recipient = Address.parse(intent.recipient);
  const treasury = ctx.treasury ? Address.parse(ctx.treasury) : undefined;
  const fee = intent.feeMinor ?? 0n;
  const legs: Array<{ to: Address; amount: bigint; comment: string }> = [
    { to: recipient, amount: minor, comment: intentMemo(intent) },
  ];
  if (treasury && fee > 0n) legs.push({ to: treasury, amount: fee, comment: feeMemo(intent) });

  const now = ctx.now ?? new Date();
  const validUntil = Math.min(
    Math.floor(now.getTime() / 1000) + TX_VALIDITY_SECONDS,
    Math.floor(intent.expiresAt.getTime() / 1000),
  );

  if (!asset.contract) {
    return {
      kind: "ton-connect",
      validUntil,
      messages: legs.map((leg) => ({
        address: leg.to.toString({ bounceable: false, urlSafe: true }),
        amount: leg.amount.toString(),
        payload: commentCell(leg.comment).toBoc().toString("base64"),
      })),
    };
  }

  const jettonWallet = await jettonWalletOf(asset.contract, sender, ctx);
  return {
    kind: "ton-connect",
    validUntil,
    messages: legs.map((leg) => ({
      address: jettonWallet.toString({ bounceable: true, urlSafe: true }),
      amount: JETTON_GAS_NANO.toString(),
      payload: jettonTransferBody(leg.amount, leg.to, sender, leg.comment).toBoc().toString("base64"),
    })),
  };
}

/** Minimal shape of the TonAPI `/v2/accounts/{id}/events` response this adapter reads. */
interface TonApiEvents {
  events: Array<{
    event_id: string;
    timestamp: number;
    in_progress: boolean;
    actions: Array<{
      type: string;
      status: string;
      TonTransfer?: {
        amount: number;
        comment?: string;
        sender: { address: string };
        recipient: { address: string };
      };
      JettonTransfer?: {
        amount: string;
        comment?: string;
        sender?: { address: string };
        recipient?: { address: string };
        jetton: { address: string };
      };
    }>;
  }>;
}

/** Incoming transfers of one asset to one account, read from TonAPI account events. */
async function listIncoming(recipient: string, asset: Asset, ctx: VerifyContext): Promise<IncomingTransfer[]> {
  const base = tonApiBase(ctx.network);
  const account = Address.parse(recipient).toRawString();
  const startDate = Math.floor(ctx.since.getTime() / 1000);
  const url = `${base}/v2/accounts/${account}/events?limit=100&start_date=${startDate}`;
  const headers: Record<string, string> = ctx.apiKey ? { Authorization: `Bearer ${ctx.apiKey}` } : {};

  const res = await ctx.fetch(url, { headers });
  if (!res.ok) throw new Error(`tonapi ${res.status}`);
  const data = (await res.json()) as TonApiEvents;

  const wantJetton = asset.contract ? Address.parse(asset.contract).toRawString() : null;
  const out: IncomingTransfer[] = [];

  for (const event of data.events) {
    if (event.in_progress) continue;
    for (const action of event.actions) {
      if (action.status !== "ok") continue;

      if (wantJetton && action.type === "JettonTransfer" && action.JettonTransfer) {
        const t = action.JettonTransfer;
        if (Address.parse(t.jetton.address).toRawString() !== wantJetton) continue;
        if (t.recipient && Address.parse(t.recipient.address).toRawString() !== account) continue;
        out.push({
          txHash: event.event_id,
          amountMinor: BigInt(t.amount),
          timestamp: new Date(event.timestamp * 1000),
          ...(t.comment !== undefined ? { memo: t.comment } : {}),
          ...(t.sender ? { sender: t.sender.address } : {}),
        });
      }

      if (!wantJetton && action.type === "TonTransfer" && action.TonTransfer) {
        const t = action.TonTransfer;
        if (Address.parse(t.recipient.address).toRawString() !== account) continue;
        out.push({
          txHash: event.event_id,
          amountMinor: BigInt(t.amount),
          timestamp: new Date(event.timestamp * 1000),
          sender: t.sender.address,
          ...(t.comment !== undefined ? { memo: t.comment } : {}),
        });
      }
    }
  }
  return out;
}

/** One-intent check on top of `listIncoming`. Kept for tests and ad-hoc use. */
async function verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck> {
  let transfers: IncomingTransfer[];
  try {
    transfers = await listIncoming(intent.recipient, intent.money.asset, ctx);
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
  const hit = matchTransfers([intent], transfers).matched[0];
  if (!hit) return { status: "pending" };
  return {
    status: "confirmed",
    txHash: hit.transfer.txHash,
    observedMinor: hit.transfer.amountMinor,
    ...(hit.transfer.sender ? { sender: hit.transfer.sender } : {}),
  };
}

export const tonAdapter: ChainAdapter = {
  chain: "ton",
  family: "ton",
  displayName: "TON",
  assets: TON_ASSETS,
  supportsMemo: true,
  validateAddress(address) {
    try {
      Address.parse(address);
      return true;
    } catch {
      return false;
    }
  },
  normalizeAddress: toUserFriendly,
  buildPaymentRequest,
  buildWalletTransaction,
  listIncoming,
  verifyPayment,
  verifyOwnershipProof: verifyTonProof,
};
