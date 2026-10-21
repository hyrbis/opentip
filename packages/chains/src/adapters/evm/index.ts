import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  matchTransfers,
  tagAmount,
  type Asset,
  type ChainId,
  type IncomingTransfer,
  type PaymentIntent,
} from "@opentip/core";
import type { ChainAdapter, PaymentCheck, PaymentRequest, VerifyContext } from "../../adapter";

/** One EVM network. Each network gets its own adapter from `createEvmAdapter`. */
export interface EvmNetwork {
  chain: ChainId;
  /** EIP-155 chain id, e.g. 8453 for Base. */
  chainId: number;
  displayName: string;
  assets: readonly Asset[];
  defaultRpcUrl: string;
  /** Average block time, used to size the log lookback window. */
  blockTimeMs: number;
}

/** keccak256("Transfer(address,address,uint256)"), the ERC-20 Transfer event topic. */
export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const MIN_LOOKBACK = 100n;
const MAX_LOOKBACK = 10_000n;
const LOOKBACK_MARGIN = 50;

/** Returns the EIP-55 checksummed form of a well-formed address. */
export function toChecksum(address: string): string {
  const lower = address.slice(2).toLowerCase();
  const hash = bytesToHex(keccak_256(new TextEncoder().encode(lower)));
  let out = "0x";
  for (let i = 0; i < lower.length; i++) {
    const char = lower[i]!;
    out += parseInt(hash[i]!, 16) >= 8 ? char.toUpperCase() : char;
  }
  return out;
}

function validateAddress(address: string): boolean {
  if (!ADDRESS_PATTERN.test(address)) return false;
  const hex = address.slice(2);
  if (hex === hex.toLowerCase() || hex === hex.toUpperCase()) return true;
  return address === toChecksum(address);
}

function normalizeAddress(address: string): string {
  if (!validateAddress(address)) throw new Error("Invalid EVM address");
  return toChecksum(address);
}

/** Pads a 20-byte address to the 32-byte form used in indexed log topics. */
function topicAddress(address: string): string {
  return `0x${"0".repeat(24)}${address.slice(2).toLowerCase()}`;
}

function toHex(value: bigint): string {
  return `0x${value.toString(16)}`;
}

async function rpc<T>(ctx: VerifyContext, url: string, method: string, params: unknown[]): Promise<T> {
  const res = await ctx.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`rpc ${method}: HTTP ${res.status}`);
  const data = (await res.json()) as { result?: T; error?: { message?: string } };
  if (data.error) throw new Error(`rpc ${method}: ${data.error.message ?? "unknown error"}`);
  return data.result as T;
}

/** Minimal shape of an `eth_getLogs` entry this adapter reads. */
interface RpcLog {
  transactionHash: string;
  data: string;
  topics: string[];
  removed?: boolean;
}

export function createEvmAdapter(network: EvmNetwork): ChainAdapter {
  /**
   * Builds an EIP-681 ERC-20 transfer link. The amount carries the intent tag,
   * because EVM transfers have no memo.
   */
  function buildPaymentRequest(intent: PaymentIntent): PaymentRequest {
    if (intent.tag === undefined) throw new Error("EVM intent needs an amount tag");
    const { asset, minor } = intent.money;
    if (asset.contract === undefined) throw new Error("Native transfers are not supported");
    const exactMinor = tagAmount(minor, intent.tag);
    const token = normalizeAddress(asset.contract);
    const recipient = normalizeAddress(intent.recipient);
    const uri = `ethereum:${token}@${network.chainId}/transfer?address=${recipient}&uint256=${exactMinor}`;
    return { uri, qrPayload: uri, exactMinor };
  }

  /** ERC-20 Transfer logs to one recipient inside a lookback window sized from `ctx.since`. */
  async function listIncoming(recipient: string, asset: Asset, ctx: VerifyContext): Promise<IncomingTransfer[]> {
    if (asset.contract === undefined) throw new Error("Native transfers are not supported");
    const token = asset.contract.toLowerCase();
    const url = ctx.rpcUrl ?? network.defaultRpcUrl;

    const latest = BigInt(await rpc<string>(ctx, url, "eth_blockNumber", []));
    let lookback = BigInt(
      Math.ceil((Date.now() - ctx.since.getTime()) / network.blockTimeMs) + LOOKBACK_MARGIN,
    );
    if (lookback < MIN_LOOKBACK) lookback = MIN_LOOKBACK;
    if (lookback > MAX_LOOKBACK) lookback = MAX_LOOKBACK;
    const fromBlock = latest > lookback ? latest - lookback : 0n;

    const logs = await rpc<RpcLog[]>(ctx, url, "eth_getLogs", [
      {
        fromBlock: toHex(fromBlock),
        toBlock: "latest",
        address: token,
        topics: [TRANSFER_TOPIC, null, topicAddress(recipient)],
      },
    ]);

    const out: IncomingTransfer[] = [];
    for (const log of logs) {
      if (log.removed === true) continue;
      const from = log.topics[1];
      out.push({
        txHash: log.transactionHash,
        amountMinor: BigInt(log.data),
        ...(from ? { sender: toChecksum(`0x${from.slice(-40)}`) } : {}),
      });
    }
    return out;
  }

  /** One-intent check on top of `listIncoming`. The tag in the last digits identifies the intent. */
  async function verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck> {
    let transfers: IncomingTransfer[];
    try {
      buildPaymentRequest(intent); // validates the tag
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

  return {
    chain: network.chain,
    family: "evm",
    displayName: network.displayName,
    assets: network.assets,
    supportsMemo: false,
    validateAddress,
    normalizeAddress,
    buildPaymentRequest,
    listIncoming,
    verifyPayment,
  };
}

/** Native USDC on Base mainnet. */
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

// Native ETH is out of scope: eth_getLogs does not show incoming native transfers.
export const BASE_ASSETS: readonly Asset[] = [
  { chain: "base", symbol: "USDC", decimals: 6, contract: BASE_USDC, stable: true },
];

export const baseAdapter = createEvmAdapter({
  chain: "base",
  chainId: 8453,
  displayName: "Base",
  assets: BASE_ASSETS,
  defaultRpcUrl: "https://mainnet.base.org",
  blockTimeMs: 2000,
});
