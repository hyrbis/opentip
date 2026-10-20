import { Address } from "@ton/core";
import { intentMemo, isAtLeast, type Asset, type PaymentIntent } from "@opentip/core";
import type { ChainAdapter, PaymentCheck, PaymentRequest, VerifyContext } from "../../adapter";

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

async function verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck> {
  const base = ctx.network === "testnet" ? "https://testnet.tonapi.io" : "https://tonapi.io";
  const account = Address.parse(intent.recipient).toRawString();
  const startDate = Math.floor(ctx.since.getTime() / 1000);
  const url = `${base}/v2/accounts/${account}/events?limit=50&start_date=${startDate}`;
  const headers: Record<string, string> = ctx.apiKey ? { Authorization: `Bearer ${ctx.apiKey}` } : {};

  const res = await ctx.fetch(url, { headers });
  if (!res.ok) return { status: "failed", reason: `tonapi ${res.status}` };
  const data = (await res.json()) as TonApiEvents;

  const memo = intentMemo(intent);
  const wantJetton = intent.money.asset.contract
    ? Address.parse(intent.money.asset.contract).toRawString()
    : null;

  for (const event of data.events) {
    if (event.in_progress) continue;
    for (const action of event.actions) {
      if (action.status !== "ok") continue;

      if (wantJetton && action.type === "JettonTransfer" && action.JettonTransfer) {
        const t = action.JettonTransfer;
        if (t.comment !== memo) continue;
        if (Address.parse(t.jetton.address).toRawString() !== wantJetton) continue;
        const observed = { asset: intent.money.asset, minor: BigInt(t.amount) };
        if (!isAtLeast(observed, intent.money)) continue;
        return {
          status: "confirmed",
          txHash: event.event_id,
          observedMinor: observed.minor,
          ...(t.sender ? { sender: t.sender.address } : {}),
        };
      }

      if (!wantJetton && action.type === "TonTransfer" && action.TonTransfer) {
        const t = action.TonTransfer;
        if (t.comment !== memo) continue;
        const observed = { asset: intent.money.asset, minor: BigInt(t.amount) };
        if (!isAtLeast(observed, intent.money)) continue;
        return {
          status: "confirmed",
          txHash: event.event_id,
          observedMinor: observed.minor,
          sender: t.sender.address,
        };
      }
    }
  }
  return { status: "pending" };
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
  verifyPayment,
};
