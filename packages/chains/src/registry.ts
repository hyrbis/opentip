import type { ChainId } from "@opentip/core";
import type { ChainAdapter } from "./adapter";
import { baseAdapter } from "./adapters/evm/index";
import { solanaAdapter } from "./adapters/solana/index";
import { tonAdapter } from "./adapters/ton/index";
import { tronAdapter } from "./adapters/tron/index";

const adapters = new Map<ChainId, ChainAdapter>(
  [tonAdapter, tronAdapter, baseAdapter, solanaAdapter].map((a) => [a.chain, a]),
);

export function registerAdapter(adapter: ChainAdapter): void {
  adapters.set(adapter.chain, adapter);
}

export function getAdapter(chain: ChainId): ChainAdapter {
  const adapter = adapters.get(chain);
  if (!adapter) throw new Error(`No adapter registered for chain "${chain}"`);
  return adapter;
}

export function listAdapters(): ChainAdapter[] {
  return [...adapters.values()];
}
