"use client";

import { useState } from "react";

/** Shows a value and copies it on tap. */
export function CopyButton({ label, value, display }: { label: string; value: string; display?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied. The value stays visible for manual copy.
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 text-left transition-colors hover:bg-surface-strong"
    >
      <span className="flex min-w-0 flex-col">
        <span className="eyebrow">{label}</span>
        <code className="mono-amount truncate text-base">{display ?? value}</code>
      </span>
      <span className={`shrink-0 text-xs ${copied ? "text-accent" : "text-fg-muted"}`}>
        {copied ? "Copied" : "Copy"}
      </span>
    </button>
  );
}
