import type { ChainId } from "@opentip/core";

/** Block explorer link for a transaction, or null when the chain has no known explorer. */
export function txUrl(chain: ChainId, txHash: string, network: "mainnet" | "testnet"): string | null {
  const hash = encodeURIComponent(txHash);
  switch (chain) {
    case "ton":
      return `https://${network === "testnet" ? "testnet." : ""}tonviewer.com/transaction/${hash}`;
    case "tron":
      return `https://tronscan.org/#/transaction/${hash}`;
    case "base":
      return `https://basescan.org/tx/${hash}`;
    case "solana":
      return `https://solscan.io/tx/${hash}`;
    default:
      return null;
  }
}
