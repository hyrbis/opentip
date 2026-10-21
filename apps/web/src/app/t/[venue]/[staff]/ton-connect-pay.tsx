"use client";

import { useState } from "react";
import { CHAIN, TonConnectButton, useTonConnectUI, useTonWallet } from "@tonconnect/ui-react";

interface TonConnectPayProps {
  intentId: string;
  label: string;
  network: "mainnet" | "testnet";
  className: string;
}

interface WalletTransactionResponse {
  validUntil: number;
  messages: Array<{ address: string; amount: string; payload?: string }>;
  error?: string;
}

/** "Pay from wallet" for TON: asks the server for the tip + fee messages and hands them to the wallet. */
export function TonConnectPay({ intentId, label, network, className }: TonConnectPayProps) {
  const [tonConnectUI] = useTonConnectUI();
  const wallet = useTonWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setError(null);
    if (!wallet) {
      await tonConnectUI.openModal();
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/intents/${intentId}/transaction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sender: wallet.account.address }),
      });
      const tx = (await res.json().catch(() => null)) as WalletTransactionResponse | null;
      if (!res.ok || !tx) {
        setError(tx?.error ?? "Could not prepare the transaction.");
        return;
      }
      await tonConnectUI.sendTransaction({
        validUntil: tx.validUntil,
        network: network === "testnet" ? CHAIN.TESTNET : CHAIN.MAINNET,
        messages: tx.messages,
      });
    } catch (e) {
      // The wallet rejected or the user closed it. Nothing was sent.
      setError(
        e instanceof Error && /reject|cancel|declin/i.test(e.message)
          ? "Cancelled in the wallet."
          : "The wallet did not sign.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <button type="button" onClick={pay} disabled={busy} className={className}>
        {busy ? (
          <>
            <span className="status-dot" aria-hidden="true" />
            Waiting for the wallet…
          </>
        ) : wallet ? (
          label
        ) : (
          "Connect wallet"
        )}
      </button>
      {wallet ? (
        <div className="flex items-center gap-3">
          <span className="eyebrow">connected</span>
          <TonConnectButton className="scale-90" />
        </div>
      ) : (
        <p className="eyebrow text-center">Tonkeeper · MyTonWallet · @wallet</p>
      )}
      {error ? <p className="text-center text-sm text-danger">{error}</p> : null}
    </div>
  );
}
