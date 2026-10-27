"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

/** Adds a staff member to the venue and reloads the server data. */
export function AddStaffForm({ venueSlug }: { venueSlug: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const trimmedRole = role.trim();
      const res = await fetch(`/api/admin/venues/${venueSlug}/staff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: name.trim(), ...(trimmedRole ? { role: trimmedRole } : {}) }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
        setError(typeof data?.error === "string" ? data.error : "Could not add. Try again.");
        return;
      }
      setName("");
      setRole("");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="field">
        <span className="sr-only">Name</span>
        <input
          className="!text-base"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name"
          required
          maxLength={60}
          autoComplete="off"
        />
      </label>
      <label className="field">
        <span className="sr-only">Role</span>
        <input
          className="!text-base"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="Role (optional)"
          maxLength={40}
          autoComplete="off"
        />
      </label>
      <button type="submit" disabled={busy || name.trim() === ""} className="btn-ghost">
        {busy ? "Adding…" : "Add staff member"}
      </button>
      {error ? <p className="text-center text-sm text-danger">{error}</p> : null}
    </form>
  );
}
