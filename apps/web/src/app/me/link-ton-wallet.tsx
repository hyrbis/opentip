"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTonConnectUI, useTonWallet, type Wallet } from "@tonconnect/ui-react";

type ProofReply = NonNullable<NonNullable<Wallet["connectItems"]>["tonProof"]>;

function hasProof(reply: ProofReply | undefined): reply is Extract<ProofReply, { proof: unknown }> {
  return reply !== undefined && "proof" in reply;
}

/**
 * Links a TON wallet by TON Connect `ton_proof`. The server issues the payload,
 * the wallet signs it, and the server checks the signature before it stores the address.
 */
export function LinkTonWallet({
  payloadUrl = "/api/me/ton-proof",
  linkUrl = "/api/me/wallets",
}: {
  /** Endpoint that issues the `ton_proof` payload. */
  payloadUrl?: string;
  /** Endpoint that checks the proof and stores the address. */
  linkUrl?: string;
} = {}) {
  const router = useRouter();
  const [tonConnectUI] = useTonConnectUI();
  const wallet = useTonWallet();
  const [payloadFailed, setPayloadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verifying = useRef(false);

  /** Asks the server for a fresh payload and hands it to TON Connect. Returns false on failure. */
  const preparePayload = useCallback(async (): Promise<boolean> => {
    tonConnectUI.setConnectRequestParameters({ state: "loading" });
    try {
      const res = await fetch(payloadUrl, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { payload?: string } | null;
      if (!res.ok || !data?.payload) throw new Error("no payload");
      tonConnectUI.setConnectRequestParameters({ state: "ready", value: { tonProof: data.payload } });
      return true;
    } catch {
      tonConnectUI.setConnectRequestParameters(null);
      return false;
    }
  }, [tonConnectUI, payloadUrl]);

  useEffect(() => {
    let cancelled = false;
    void preparePayload().then((ok) => {
      if (!cancelled) setPayloadFailed(!ok);
    });
    return () => {
      cancelled = true;
    };
  }, [preparePayload]);

  useEffect(() => {
    return tonConnectUI.onStatusChange(async (connected) => {
      const reply = connected?.connectItems?.tonProof;
      if (!connected || !hasProof(reply) || verifying.current) return;
      verifying.current = true;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(linkUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chain: "ton",
            address: connected.account.address,
            publicKey: connected.account.publicKey,
            walletStateInit: connected.account.walletStateInit,
            proof: reply.proof,
          }),
        });
        if (res.ok) {
          router.refresh();
        } else {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setError(data?.error ?? "Could not link the wallet.");
        }
      } catch {
        setError("Network error. Try again.");
      } finally {
        // Disconnect so the next attempt asks the wallet for a fresh proof.
        await tonConnectUI.disconnect().catch(() => undefined);
        verifying.current = false;
        setBusy(false);
        setPayloadFailed(!(await preparePayload()));
      }
    });
  }, [tonConnectUI, router, preparePayload, linkUrl]);

  const connectedWithoutProof = wallet !== null && !hasProof(wallet.connectItems?.tonProof) && !busy;

  return (
    <div className="flex flex-col items-stretch gap-2">
      {connectedWithoutProof ? (
        <>
          <p className="text-sm text-fg-muted">Wallet connected without proof. Disconnect and try again.</p>
          <button type="button" onClick={() => void tonConnectUI.disconnect()} className="btn-text self-start">
            Disconnect
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => void tonConnectUI.openModal()}
          disabled={busy || payloadFailed}
          className="btn-primary"
        >
          {busy ? (
            <>
              <span className="status-dot" aria-hidden="true" />
              Checking the signature…
            </>
          ) : (
            "Link TON wallet"
          )}
        </button>
      )}
      {payloadFailed ? (
        <p className="text-sm text-fg-muted">Could not prepare the wallet request. Reload the page.</p>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}
