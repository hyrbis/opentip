import type { BuildContext, ChainAdapter } from "@opentip/chains";
import type { Asset, ChainId } from "@opentip/core";

const TREASURY_ENV: Partial<Record<ChainId, string>> = {
  ton: "TREASURY_TON",
  solana: "TREASURY_SOLANA",
};

/** OpenTip treasury address for a chain, or undefined when the fee is switched off for it. */
export function treasuryFor(chain: ChainId): string | undefined {
  const name = TREASURY_ENV[chain];
  const value = name ? process.env[name]?.trim() : undefined;
  return value ? value : undefined;
}

export function chainNetwork(chain: ChainId): "mainnet" | "testnet" {
  const flag = {
    ton: process.env.TON_NETWORK,
    tron: process.env.TRON_NETWORK,
    solana: process.env.SOLANA_NETWORK,
  }[chain as "ton" | "tron" | "solana"];
  return flag === "testnet" ? "testnet" : "mainnet";
}

/**
 * Assets a guest can pick on this chain. Token contracts in the adapters are mainnet
 * addresses, so on a testnet only the native coin is offered.
 */
export function payableAssets(adapter: ChainAdapter): readonly Asset[] {
  if (chainNetwork(adapter.chain) === "mainnet") return adapter.assets;
  return adapter.assets.filter((a) => a.contract === undefined);
}

/** Server-side settings for building a wallet transaction. Keys never reach the client. */
export function buildContext(chain: ChainId, sender: string): BuildContext {
  const ctx: BuildContext = { fetch: globalThis.fetch, sender, network: chainNetwork(chain) };
  const treasury = treasuryFor(chain);
  if (treasury) ctx.treasury = treasury;
  if (chain === "ton" && process.env.TONAPI_KEY) ctx.apiKey = process.env.TONAPI_KEY;
  return ctx;
}
