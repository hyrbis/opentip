import type { VerifyContext } from "@opentip/chains";
import type { ChainId } from "@opentip/core";

function network(flag: string | undefined): "mainnet" | "testnet" {
  return flag === "testnet" ? "testnet" : "mainnet";
}

/** Indexer settings per chain. Keys and RPC URLs come from the worker's environment only. */
export function verifyContext(chain: ChainId, since: Date): VerifyContext {
  const env = process.env;
  const ctx: VerifyContext = { fetch: globalThis.fetch, since };
  switch (chain) {
    case "ton":
      if (env.TONAPI_KEY) ctx.apiKey = env.TONAPI_KEY;
      ctx.network = network(env.TON_NETWORK);
      break;
    case "tron":
      if (env.TRONGRID_API_KEY) ctx.apiKey = env.TRONGRID_API_KEY;
      ctx.network = network(env.TRON_NETWORK);
      break;
    case "solana":
      if (env.SOLANA_RPC_URL) ctx.rpcUrl = env.SOLANA_RPC_URL;
      ctx.network = network(env.SOLANA_NETWORK);
      break;
    case "base":
      if (env.EVM_RPC_URL_BASE) ctx.rpcUrl = env.EVM_RPC_URL_BASE;
      break;
    case "polygon":
      if (env.EVM_RPC_URL_POLYGON) ctx.rpcUrl = env.EVM_RPC_URL_POLYGON;
      break;
    case "arbitrum":
      if (env.EVM_RPC_URL_ARBITRUM) ctx.rpcUrl = env.EVM_RPC_URL_ARBITRUM;
      break;
  }
  return ctx;
}

const TREASURY_ENV: Partial<Record<ChainId, string>> = {
  ton: "TREASURY_TON",
  solana: "TREASURY_SOLANA",
};

/** Treasury wallets that receive the guest-paid service fee (ADR 0007). */
export function treasuries(): Array<{ chain: ChainId; address: string }> {
  const out: Array<{ chain: ChainId; address: string }> = [];
  for (const [chain, name] of Object.entries(TREASURY_ENV) as Array<[ChainId, string]>) {
    const value = process.env[name]?.trim();
    if (value) out.push({ chain, address: value });
  }
  return out;
}

/** Block explorer link for a transaction. The network flags pick the testnet explorer. */
export function explorerUrl(chain: ChainId, txHash: string): string | undefined {
  const env = process.env;
  switch (chain) {
    case "ton":
      return network(env.TON_NETWORK) === "testnet"
        ? `https://testnet.tonviewer.com/transaction/${txHash}`
        : `https://tonviewer.com/transaction/${txHash}`;
    case "tron":
      return network(env.TRON_NETWORK) === "testnet"
        ? `https://nile.tronscan.org/#/transaction/${txHash}`
        : `https://tronscan.org/#/transaction/${txHash}`;
    case "base":
      return `https://basescan.org/tx/${txHash}`;
    case "solana":
      return network(env.SOLANA_NETWORK) === "testnet"
        ? `https://solscan.io/tx/${txHash}?cluster=devnet`
        : `https://solscan.io/tx/${txHash}`;
    case "polygon":
      return `https://polygonscan.com/tx/${txHash}`;
    case "arbitrum":
      return `https://arbiscan.io/tx/${txHash}`;
  }
}
