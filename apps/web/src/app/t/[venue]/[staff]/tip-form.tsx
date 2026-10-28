"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";
import { toDataURL } from "qrcode";
import { computeServiceFee, defaultFeePolicy, formatAmount, parseAmount, type ChainId } from "@opentip/core";
import { ReviewForm } from "./review-form";
import { TonConnectPay } from "./ton-connect-pay";

/** One payable asset, as plain serializable data. */
export interface TipOption {
  chain: ChainId;
  symbol: string;
  decimals: number;
  stable: boolean;
  contract?: string;
  /** True when the guest can add the service fee on this chain (ADR 0007). */
  feeAvailable: boolean;
}

type WalletConnect = { kind: "ton-connect"; network: "mainnet" | "testnet" } | null;

interface TipFormProps {
  venueSlug: string;
  staffSlug: string;
  /** Display name of the staff member, for the review placeholder. */
  staffName: string;
  options: TipOption[];
}

type Phase = "pick" | "creating" | "pay" | "confirmed" | "expired";

interface Payment {
  id: string;
  uri?: string;
  memo?: string;
  recipient: string;
  chainName: string;
  amount: string;
  exactAmount: string;
  symbol: string;
  feeAmount: string | null;
  walletConnect: WalletConnect;
  expiresAt: number;
  qrDataUrl: string;
}

interface CreateIntentResponse {
  id: string;
  uri?: string;
  qrPayload: string;
  memo?: string;
  recipient: string;
  chainName: string;
  exactMinor: string;
  exactAmount: string;
  amount: string;
  symbol: string;
  feeAmount: string | null;
  walletConnect: WalletConnect;
  expiresAt: string;
}

const STABLE_PRESETS = ["2", "5", "10", "20"];
const VOLATILE_PRESETS = ["0.5", "1", "2", "5"];
const AMOUNT_PATTERN = /^\d+(\.\d+)?$/;
const POLL_INTERVAL_MS = 4000;

const step = (i: number) => ({ "--i": i }) as CSSProperties;

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function shorten(address: string): string {
  return address.length > 16 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address;
}

function CopyRow({ label, value, display, suffix }: { label: string; value: string; display?: string; suffix?: string }) {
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
        <code className="mono-amount truncate text-base">
          {display ?? value}
          {suffix ? ` ${suffix}` : ""}
        </code>
      </span>
      <span className={`shrink-0 text-xs ${copied ? "text-accent" : "text-fg-muted"}`}>
        {copied ? "Copied" : "Copy"}
      </span>
    </button>
  );
}

/** Fee preview for the pick screen. Mirrors the server, which computes the real value. */
function previewFee(option: TipOption, amount: string): string | null {
  try {
    const asset = {
      chain: option.chain,
      symbol: option.symbol,
      decimals: option.decimals,
      stable: option.stable,
      ...(option.contract ? { contract: option.contract } : {}),
    };
    const money = parseAmount(amount, asset);
    if (money.minor <= 0n) return null;
    return formatAmount(computeServiceFee(money, defaultFeePolicy(option.decimals)));
  } catch {
    return null;
  }
}

function defaultOptionIndex(options: TipOption[]): number {
  const stable = options.findIndex((o) => o.stable);
  return stable === -1 ? 0 : stable;
}

export function TipForm({ venueSlug, staffSlug, staffName, options }: TipFormProps) {
  const [phase, setPhase] = useState<Phase>("pick");
  const [optionIndex, setOptionIndex] = useState(() => defaultOptionIndex(options));
  const [amount, setAmount] = useState("");
  const [feeOn, setFeeOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [now, setNow] = useState(0);

  const option = options[optionIndex] ?? options[0]!;
  const presets = option.stable ? STABLE_PRESETS : VOLATILE_PRESETS;
  const trimmedAmount = amount.trim();
  const amountValid = AMOUNT_PATTERN.test(trimmedAmount);
  const feePreview = option.feeAvailable && feeOn && amountValid ? previewFee(option, trimmedAmount) : null;
  const paymentId = phase === "pay" ? payment?.id : undefined;
  const expiresAt = payment?.expiresAt;

  // Poll the server for confirmation while the guest pays.
  useEffect(() => {
    if (!paymentId) return;
    let cancelled = false;
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch(`/api/intents/${paymentId}`, { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { status: string };
        if (cancelled) return;
        if (data.status === "confirmed") setPhase("confirmed");
        else if (data.status === "expired") setPhase("expired");
      } catch {
        // Network errors are transient. The next tick retries.
      } finally {
        inFlight = false;
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [paymentId]);

  // Tick the countdown once per second and expire at zero.
  useEffect(() => {
    if (!paymentId || expiresAt === undefined) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= expiresAt) setPhase("expired");
    }, 1000);
    return () => clearInterval(timer);
  }, [paymentId, expiresAt]);

  function selectOption(index: number) {
    setOptionIndex(index);
    setAmount("");
    setError(null);
  }

  function reset() {
    setPhase("pick");
    setPayment(null);
    setError(null);
  }

  async function submit() {
    if (!amountValid) return;
    setPhase("creating");
    setError(null);
    try {
      const res = await fetch("/api/intents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venue: venueSlug,
          staff: staffSlug,
          chain: option.chain,
          symbol: option.symbol,
          amount: trimmedAmount,
          fee: feeOn,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (CreateIntentResponse & { error?: string })
        | null;
      if (!res.ok || !data) {
        setError(data?.error ?? "Could not create the payment. Try again.");
        setPhase("pick");
        return;
      }
      const qrDataUrl = await toDataURL(data.qrPayload, {
        width: 512,
        margin: 0,
        color: { dark: "#07090e", light: "#ffffff" },
      });
      setPayment({
        id: data.id,
        ...(data.uri ? { uri: data.uri } : {}),
        ...(data.memo ? { memo: data.memo } : {}),
        recipient: data.recipient,
        chainName: data.chainName,
        amount: data.amount,
        exactAmount: data.exactAmount,
        symbol: data.symbol,
        feeAmount: data.feeAmount,
        walletConnect: data.walletConnect,
        expiresAt: new Date(data.expiresAt).getTime(),
        qrDataUrl,
      });
      setNow(Date.now());
      setPhase("pay");
    } catch {
      setError("Network error. Try again.");
      setPhase("pick");
    }
  }

  if (phase === "pay" && payment) {
    const needsExact = !payment.uri || payment.exactAmount !== payment.amount;
    return (
      <section className="ticket reveal flex flex-col" style={step(0)} key="pay">
        <div className="flex flex-col items-center gap-5 p-6 pb-7">
          <div className="flex w-full items-start justify-between">
            <div className="flex flex-col gap-1">
              <span className="eyebrow">Tip</span>
              <span className="mono-amount text-4xl">
                {payment.amount} <span className="text-xl text-fg-muted">{payment.symbol}</span>
              </span>
            </div>
            {payment.feeAmount ? (
              <div className="flex flex-col items-end gap-1">
                <span className="eyebrow">+ fee</span>
                <span className="mono-amount text-lg text-fg-muted">{payment.feeAmount}</span>
              </div>
            ) : null}
          </div>

          {payment.walletConnect ? (
            <TonConnectPay
              intentId={payment.id}
              network={payment.walletConnect.network}
              className="btn-primary"
              label={
                payment.feeAmount
                  ? `Pay ${payment.amount} + ${payment.feeAmount} ${payment.symbol}`
                  : `Pay ${payment.amount} ${payment.symbol}`
              }
            />
          ) : payment.uri ? (
            <a href={payment.uri} className="btn-primary">
              Open wallet
            </a>
          ) : null}
        </div>

        <div className="tear" aria-hidden="true" />

        <div className="flex flex-col items-center gap-5 p-6 pt-7">
          <p className="eyebrow">
            {payment.walletConnect ? "or scan with any wallet" : `scan with a ${payment.chainName} wallet`}
          </p>
          <div className="qr-frame">
            <Image
              unoptimized
              src={payment.qrDataUrl}
              alt="Payment QR code"
              width={208}
              height={208}
              className="block h-52 w-52"
            />
          </div>
          {payment.walletConnect && payment.uri ? (
            <a href={payment.uri} className="btn-ghost">
              Open wallet app
            </a>
          ) : null}
          <div className="flex w-full flex-col rounded-2xl border border-line bg-black/30">
            {needsExact ? (
              <>
                <p className="px-4 pt-3 text-sm text-fg-muted">
                  Send exactly this amount on {payment.chainName}. The last digits identify your tip.
                </p>
                <CopyRow label="Amount" value={payment.exactAmount} suffix={payment.symbol} />
              </>
            ) : null}
            <CopyRow label="Address" value={payment.recipient} display={shorten(payment.recipient)} />
            {payment.memo ? <CopyRow label="Comment · keep as is" value={payment.memo} /> : null}
          </div>
          <div className="flex items-center gap-2 text-sm text-fg-muted">
            <span className="status-dot" aria-hidden="true" />
            Waiting for the chain · {formatCountdown(payment.expiresAt - now)}
          </div>
          <button type="button" onClick={reset} className="btn-text">
            Start over
          </button>
        </div>
      </section>
    );
  }

  if (phase === "confirmed" && payment) {
    return (
      <section className="card flex flex-col items-center gap-5 p-8 text-center" key="confirmed">
        <div className="relative grid h-28 w-28 place-items-center">
          <span
            className="absolute inset-0 rounded-full border border-accent/60"
            style={{ animation: "pulse-ring 1.8s ease-out infinite" }}
            aria-hidden="true"
          />
          <span
            className="absolute inset-0 rounded-full border border-accent/40"
            style={{ animation: "pulse-ring 1.8s ease-out 0.6s infinite" }}
            aria-hidden="true"
          />
          <svg
            viewBox="0 0 24 24"
            className="relative h-28 w-28 text-accent"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" style={{ strokeDasharray: 63, strokeDashoffset: 63, animation: "draw 0.7s ease-out forwards" }} />
            <path
              d="m7.5 12.5 3 3 6-6.5"
              style={{ strokeDasharray: 14, strokeDashoffset: 14, animation: "draw 0.4s ease-out 0.55s forwards" }}
            />
          </svg>
        </div>
        <div className="reveal flex flex-col gap-2" style={step(4)}>
          <h2 className="font-display text-3xl font-800 tracking-tight">Tip received</h2>
          <p className="mono-amount text-2xl">
            {payment.amount} <span className="text-base text-fg-muted">{payment.symbol}</span>
          </p>
          <p className="text-fg-muted">Straight to their wallet. Thank you!</p>
        </div>
        <ReviewForm intentId={payment.id} staffName={staffName} style={step(5)} />
        <button type="button" onClick={reset} className="btn-text reveal" style={step(6)}>
          Tip again
        </button>
      </section>
    );
  }

  if (phase === "expired") {
    return (
      <section className="card reveal flex flex-col items-center gap-4 p-8 text-center" key="expired">
        <h2 className="font-display text-2xl font-700">This request expired</h2>
        <p className="text-fg-muted">Nothing was charged. Start again when you are ready.</p>
        <button type="button" onClick={reset} className="btn-primary">
          Try again
        </button>
      </section>
    );
  }

  const creating = phase === "creating";
  const label = creating
    ? "Preparing…"
    : amountValid
      ? `Tip ${trimmedAmount} ${option.symbol}`
      : "Pick an amount";

  return (
    <section className="card flex flex-col gap-5 p-5" key="pick">
      {options.length > 1 ? (
        <div role="radiogroup" aria-label="Asset" className="reveal grid grid-cols-2 gap-2" style={step(3)}>
          {options.map((o, index) => (
            <button
              key={`${o.chain}:${o.symbol}`}
              type="button"
              role="radio"
              aria-checked={index === optionIndex}
              disabled={creating}
              onClick={() => selectOption(index)}
              className="chip"
            >
              {o.symbol}
            </button>
          ))}
        </div>
      ) : (
        <p className="eyebrow reveal" style={step(3)}>
          Pay in {option.symbol}
        </p>
      )}

      <div className="reveal grid grid-cols-4 gap-2" style={step(4)}>
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={preset === trimmedAmount}
            disabled={creating}
            onClick={() => {
              setAmount(preset);
              setError(null);
            }}
            className="chip"
          >
            {preset}
          </button>
        ))}
      </div>

      <label className="field reveal" style={step(5)}>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          aria-label={`Custom amount, ${option.symbol}`}
          value={amount}
          disabled={creating}
          onChange={(e) => {
            setAmount(e.target.value.replace(",", "."));
            setError(null);
          }}
        />
        <span className="font-display text-lg font-700 text-fg-muted">{option.symbol}</span>
      </label>

      {option.feeAvailable ? (
        <label className="reveal flex cursor-pointer items-center gap-3 rounded-2xl border border-line px-4 py-3" style={step(6)}>
          <input
            type="checkbox"
            checked={feeOn}
            disabled={creating}
            onChange={(e) => setFeeOn(e.target.checked)}
            className="peer sr-only"
          />
          <span className="switch" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-base">
              Add service fee
              {feePreview ? <span className="mono-amount text-fg-muted"> · {feePreview} {option.symbol}</span> : null}
            </span>
            <span className="text-sm text-fg-muted">Keeps OpenTip free for staff. The whole tip goes to them.</span>
          </span>
        </label>
      ) : null}

      <div className="reveal flex flex-col gap-2" style={step(7)}>
        <button type="button" onClick={submit} disabled={creating || !amountValid} className="btn-primary">
          {label}
        </button>
        {error ? <p className="text-center text-sm text-danger">{error}</p> : null}
      </div>
    </section>
  );
}
