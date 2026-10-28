"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ChainId } from "@opentip/core";

/** Removes the linked wallet of one chain and reloads the server data. */
export function UnlinkWallet({ chain, url = `/api/me/wallets/${chain}` }: { chain: ChainId; url?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unlink() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) {
        setError("Could not unlink. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" onClick={unlink} disabled={busy} className="btn-text">
        {busy ? "Unlinking…" : "Unlink"}
      </button>
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </span>
  );
}
