"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { toDataURL } from "qrcode";
import { computeServiceFee, defaultFeePolicy, formatAmount, parseAmount, type ChainId } from "@opentip/core";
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

const primaryButton =
  "flex min-h-12 w-full items-center justify-center rounded-xl bg-zinc-900 px-4 text-base font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300";
const textButton = "min-h-12 w-full text-sm text-zinc-500 underline-offset-4 hover:underline";

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function CopyRow({ label, value, suffix }: { label: string; value: string; suffix?: string }) {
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
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col">
        <span className="text-xs text-zinc-500">{label}</span>
        <code className="font-mono text-sm break-all">
          {value}
          {suffix ? ` ${suffix}` : ""}
        </code>
      </div>
      <button
        type="button"
        onClick={copy}
        className="min-h-10 shrink-0 rounded-lg border border-zinc-200 px-3 text-sm dark:border-zinc-800"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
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

export function TipForm({ venueSlug, staffSlug, options }: TipFormProps) {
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
      const qrDataUrl = await toDataURL(data.qrPayload, { width: 256, margin: 1 });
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
    return (
      <section className="flex flex-col items-center gap-5">
        <p className="text-2xl font-semibold">
          {payment.amount} {payment.symbol}
        </p>
        {payment.walletConnect ? (
          <>
            <TonConnectPay
              intentId={payment.id}
              network={payment.walletConnect.network}
              className={primaryButton}
              label={
                payment.feeAmount
                  ? `Pay ${payment.amount} + ${payment.feeAmount} ${payment.symbol}`
                  : `Pay ${payment.amount} ${payment.symbol}`
              }
            />
            <p className="text-sm text-zinc-500">Or scan the QR with any TON wallet</p>
          </>
        ) : null}
        <Image
          unoptimized
          src={payment.qrDataUrl}
          alt="Payment QR code"
          width={256}
          height={256}
          className="rounded-xl bg-white p-2"
        />
        {payment.uri ? (
          <a href={payment.uri} className={primaryButton}>
            Open wallet
          </a>
        ) : null}
        {!payment.uri || payment.exactAmount !== payment.amount ? (
          <div className="flex w-full flex-col gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <p className="text-sm text-zinc-500">
              Send exactly this amount on {payment.chainName}. The last digits identify your tip.
            </p>
            <CopyRow label="Amount" value={payment.exactAmount} suffix={payment.symbol} />
            <CopyRow label="Address" value={payment.recipient} />
          </div>
        ) : null}
        {payment.memo ? (
          <div className="flex w-full flex-col items-center gap-1 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <code className="font-mono text-base break-all">{payment.memo}</code>
            <p className="text-sm text-zinc-500">Keep the comment as is</p>
          </div>
        ) : null}
        <p className="text-sm text-zinc-500">
          Expires in {formatCountdown(payment.expiresAt - now)}
        </p>
        <button type="button" onClick={reset} className={textButton}>
          Start over
        </button>
      </section>
    );
  }

  if (phase === "confirmed" && payment) {
    return (
      <section className="flex flex-col items-center gap-4 text-center">
        <svg
          viewBox="0 0 24 24"
          className="h-24 w-24 text-emerald-500"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="m7.5 12.5 3 3 6-6.5" />
        </svg>
        <h2 className="text-2xl font-semibold">Tip received</h2>
        <p className="text-lg">
          {payment.amount} {payment.symbol}
        </p>
        <p className="text-zinc-600 dark:text-zinc-400">Thank you!</p>
        <button type="button" onClick={reset} className={primaryButton}>
          Tip again
        </button>
      </section>
    );
  }

  if (phase === "expired") {
    return (
      <section className="flex flex-col items-center gap-4 text-center">
        <h2 className="text-xl font-semibold">This request expired</h2>
        <button type="button" onClick={reset} className={primaryButton}>
          Try again
        </button>
      </section>
    );
  }

  const creating = phase === "creating";
  const label = creating
    ? "Creating…"
    : ["Tip", trimmedAmount, option.symbol].filter(Boolean).join(" ");

  return (
    <section className="flex flex-col gap-5">
      {options.length > 1 ? (
        <div
          role="radiogroup"
          aria-label="Asset"
          className="flex rounded-xl border border-zinc-200 p-1 dark:border-zinc-800"
        >
          {options.map((o, index) => {
            const selected = index === optionIndex;
            return (
              <button
                key={`${o.chain}:${o.symbol}`}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={creating}
                onClick={() => selectOption(index)}
                className={`min-h-12 flex-1 rounded-lg text-base font-medium transition-colors ${
                  selected
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                }`}
              >
                {o.symbol}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="grid grid-cols-4 gap-2">
        {presets.map((preset) => {
          const selected = preset === trimmedAmount;
          return (
            <button
              key={preset}
              type="button"
              disabled={creating}
              onClick={() => {
                setAmount(preset);
                setError(null);
              }}
              className={`min-h-12 rounded-xl border text-base font-medium transition-colors ${
                selected
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                  : "border-zinc-200 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-900"
              }`}
            >
              {preset}
            </button>
          );
        })}
      </div>

      <label className="flex flex-col gap-2">
        <span className="text-sm text-zinc-500">Custom amount, {option.symbol}</span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={amount}
          disabled={creating}
          onChange={(e) => {
            setAmount(e.target.value.replace(",", "."));
            setError(null);
          }}
          className="min-h-12 rounded-xl border border-zinc-200 bg-transparent px-4 text-lg outline-none focus:border-zinc-900 dark:border-zinc-800 dark:focus:border-zinc-100"
        />
      </label>

      {option.feeAvailable ? (
        <label className="flex items-start gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
          <input
            type="checkbox"
            checked={feeOn}
            disabled={creating}
            onChange={(e) => setFeeOn(e.target.checked)}
            className="mt-1 h-5 w-5 accent-zinc-900 dark:accent-zinc-100"
          />
          <span className="flex flex-col gap-1">
            <span className="text-base">
              Add service fee{feePreview ? ` ${feePreview} ${option.symbol}` : ""}
            </span>
            <span className="text-sm text-zinc-500">
              Keeps OpenTip free for staff. The whole tip goes to them.
            </span>
          </span>
        </label>
      ) : null}

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={creating || !amountValid}
          className={primaryButton}
        >
          {label}
        </button>
        {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </section>
  );
}
