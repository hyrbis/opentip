"use client";

import { useRouter } from "next/navigation";
import { useState, type FocusEvent, type KeyboardEvent } from "react";
import { LinkTonWallet } from "@/app/me/link-ton-wallet";
import { UnlinkWallet } from "@/app/me/unlink-wallet";
import { CopyButton } from "@/components/copy-button";

interface TeamPoolCardProps {
  venueSlug: string;
  origin: string;
  team: { id: string; active: boolean; tonAddress: string | null } | null;
  members: Array<{ id: string; displayName: string; poolShare: number }>;
}

const SHARE_MAX = 100;

function shorten(value: string): string {
  return value.length > 16 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;
}

/** Team pool switch, pool wallet and member weights of one venue. */
export function TeamPoolCard({ venueSlug, origin, team, members }: TeamPoolCardProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/admin/venues/${venueSlug}`;

  /** Sends one write and reloads the server data. */
  async function send(path: string, method: "POST" | "PATCH", body?: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) {
        setError("Could not save. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  /** Saves a weight when it changed. Puts the old value back when the input is not valid. */
  function saveShare(id: string, current: number, event: FocusEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const value = Number(input.value);
    if (input.value.trim() === "" || !Number.isInteger(value) || value < 0 || value > SHARE_MAX) {
      input.value = String(current);
      setError(`Use a whole number from 0 to ${SHARE_MAX}.`);
      return;
    }
    if (value === current) return;
    void send(`staff/${id}`, "PATCH", { poolShare: value });
  }

  function blurOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.currentTarget.blur();
  }

  if (team === null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-fg-muted">
          Let guests tip the whole team. The pool wallet belongs to the venue. OpenTip records each person&apos;s
          share. Payout is on you.
        </p>
        <button type="button" onClick={() => send("team", "POST")} disabled={busy} className="btn-ghost">
          Enable team pool
        </button>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>
    );
  }

  const tipUrl = `${origin}/t/${venueSlug}/team`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex w-full flex-col rounded-2xl border border-line bg-black/30">
        <CopyButton label="Team tip link" value={tipUrl} display={tipUrl.replace(/^https?:\/\//, "")} />
      </div>

      <div className="flex flex-col gap-2">
        <p className="eyebrow">Pool wallet · TON</p>
        {team.tonAddress === null ? (
          <LinkTonWallet payloadUrl={`${base}/team/ton-proof`} linkUrl={`${base}/team/wallet`} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <code className="mono-amount truncate">{shorten(team.tonAddress)}</code>
            <UnlinkWallet chain="ton" url={`${base}/team/wallet/ton`} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p className="eyebrow">Members</p>
        {members.length === 0 ? (
          <p className="text-fg-muted">No active staff yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                <span className={`truncate ${m.poolShare === 0 ? "text-fg-faint" : ""}`}>{m.displayName}</span>
                <label className="field !min-h-11 !w-20 shrink-0 !px-3">
                  <span className="sr-only">Pool weight of {m.displayName}</span>
                  <input
                    key={m.poolShare}
                    type="number"
                    min={0}
                    max={SHARE_MAX}
                    step={1}
                    inputMode="numeric"
                    defaultValue={m.poolShare}
                    disabled={busy}
                    onBlur={(event) => saveShare(m.id, m.poolShare, event)}
                    onKeyDown={blurOnEnter}
                    className="w-full !text-base text-right"
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-fg-faint">Weights set the split. 0 removes the person from the pool.</p>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => send(`staff/${team.id}`, "PATCH", { active: !team.active })}
          disabled={busy}
          className="btn-text !w-auto"
        >
          {team.active ? "Deactivate pool" : "Activate pool"}
        </button>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}
