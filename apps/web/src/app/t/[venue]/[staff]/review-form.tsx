"use client";

import { useState, type CSSProperties } from "react";
import { REVIEW_TEXT_MAX } from "@opentip/core";

interface ReviewFormProps {
  intentId: string;
  staffName: string;
  style?: CSSProperties;
}

type Phase = "idle" | "sending" | "done" | "error";

const STARS = [1, 2, 3, 4, 5];

/** Optional guest review after a confirmed tip. Sends nothing until the guest taps "Send review". */
export function ReviewForm({ intentId, staffName, style }: ReviewFormProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);

  if (phase === "done") {
    return (
      <p className="reveal text-fg-muted" style={style}>
        Thanks for the feedback.
      </p>
    );
  }

  const sending = phase === "sending";

  async function send() {
    if (rating === null) return;
    setPhase("sending");
    setError(null);
    try {
      const res = await fetch(`/api/intents/${intentId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, ...(text.trim() !== "" ? { text } : {}) }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      // A second send of the same review is not an error for the guest.
      if (res.ok || (res.status === 409 && data?.error === "already reviewed")) {
        setPhase("done");
        return;
      }
      setError(data?.error ?? "Could not send the review. Try again.");
      setPhase("error");
    } catch {
      setError("Network error. Try again.");
      setPhase("error");
    }
  }

  return (
    <div className="reveal flex w-full flex-col gap-3 text-left" style={style}>
      <p className="eyebrow">How was it?</p>
      <div className="grid grid-cols-5 gap-2">
        {STARS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={rating !== null && n <= rating}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            disabled={sending}
            onClick={() => {
              setRating(n);
              setError(null);
            }}
            className="chip"
          >
            <span className="text-xl" aria-hidden="true">
              ★
            </span>
          </button>
        ))}
      </div>
      <label className="field">
        <textarea
          rows={3}
          maxLength={REVIEW_TEXT_MAX}
          placeholder={`A few words for ${staffName} (optional)`}
          aria-label="Review text"
          value={text}
          disabled={sending}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button type="button" onClick={send} disabled={rating === null || sending} className="btn-ghost">
        {sending ? "Sending…" : "Send review"}
      </button>
      {error ? <p className="text-center text-sm text-danger">{error}</p> : null}
    </div>
  );
}
