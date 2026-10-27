"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";

interface StaffRowActionsProps {
  venueSlug: string;
  staffId: string;
  active: boolean;
  claimed: boolean;
  /** Absolute join link. Null when the profile is claimed or has no invite code. */
  joinUrl: string | null;
}

/** Join link, invite renewal and activation switch for one staff row. */
export function StaffRowActions({ venueSlug, staffId, active, claimed, joinUrl }: StaffRowActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/venues/${venueSlug}/staff/${staffId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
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

  return (
    <div className="flex flex-col gap-2">
      {joinUrl ? (
        <div className="flex w-full flex-col rounded-2xl border border-line bg-black/30">
          <CopyButton label="Copy join link" value={joinUrl} display={joinUrl.replace(/^https?:\/\//, "")} />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-4">
        {claimed ? null : (
          <button type="button" onClick={() => patch({ regenerateInvite: true })} disabled={busy} className="btn-text !w-auto">
            New invite
          </button>
        )}
        <button type="button" onClick={() => patch({ active: !active })} disabled={busy} className="btn-text !w-auto">
          {active ? "Deactivate" : "Activate"}
        </button>
      </div>
      {error ? <p className="text-right text-xs text-danger">{error}</p> : null}
    </div>
  );
}
