import type { Metadata } from "next";
import Image from "next/image";
import type { CSSProperties } from "react";
import { toDataURL } from "qrcode";
import { listAdapters } from "@opentip/chains";
import { formatAmount } from "@opentip/core";
import {
  findStaffById,
  findTeamForVenue,
  listPoolSharesForStaff,
  listTipsForStaff,
  type PoolShareWithTip,
  type TipWithReview,
  type WalletRow,
} from "@opentip/db";
import { CopyButton } from "@/components/copy-button";
import { TonConnectProvider } from "@/components/ton-connect-provider";
import { getDb } from "@/lib/db";
import { txUrl } from "@/lib/explorer";
import { initials } from "@/lib/initials";
import { appOrigin } from "@/lib/origin";
import { stars } from "@/lib/stars";
import { getSession } from "@/lib/session";
import { telegramBotUsername } from "@/lib/telegram";
import { chainNetwork } from "@/lib/treasury";
import { LinkTonWallet } from "./link-ton-wallet";
import { TelegramLogin } from "./telegram-login";
import { UnlinkWallet } from "./unlink-wallet";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Staff · OpenTip" };

interface PageProps {
  searchParams: Promise<{ error?: string | string[] }>;
}

const ERRORS: Record<string, string> = {
  auth: "Telegram sign-in failed. Try again.",
  unknown: "This Telegram account is not linked to any staff profile. Ask your venue for a join link.",
  taken: "This profile belongs to another Telegram account.",
  invite: "This join link is not valid.",
};

const step = (i: number) => ({ "--i": i }) as CSSProperties;

function shorten(value: string): string {
  return value.length > 16 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;
}

function SignIn({ origin, error }: { origin: string; error: string | undefined }) {
  const message = error ? ERRORS[error] : undefined;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-7 px-4 pt-8 pb-10">
      <header className="reveal flex flex-col items-center gap-2 text-center" style={step(0)}>
        <p className="eyebrow">OpenTip for staff</p>
        <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">Staff sign-in</h1>
        <p className="text-fg-muted">See your tip link, wallets and tips.</p>
      </header>
      <section className="card reveal flex flex-col items-center gap-4 p-6" style={step(1)}>
        <TelegramLogin
          botUsername={telegramBotUsername()}
          authUrl={`${origin}/api/auth/telegram`}
        />
        {message ? <p className="text-center text-sm text-danger">{message}</p> : null}
      </section>
    </main>
  );
}

function TipLine({ item, network }: { item: TipWithReview; network: "mainnet" | "testnet" }) {
  const { tip, review } = item;
  const asset = { chain: tip.chain, symbol: tip.assetSymbol, decimals: tip.decimals, stable: false };
  const link = txUrl(tip.chain, tip.txHash, network);
  return (
    <li className="flex items-center justify-between gap-3 border-t border-line py-3 first:border-t-0">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="mono-amount text-lg">
          {formatAmount({ asset, minor: tip.amountMinor })}{" "}
          <span className="text-sm text-fg-muted">{tip.assetSymbol}</span>
          {tip.feeMinor > 0n ? (
            <span className="text-sm text-fg-muted"> +{formatAmount({ asset, minor: tip.feeMinor })} fee</span>
          ) : null}
        </span>
        {review ? (
          <span className="flex flex-col gap-0.5">
            <span className="text-accent" aria-label={`${review.rating} of 5 stars`}>
              {stars(review.rating)}
            </span>
            {review.text ? (
              <span className="line-clamp-3 text-sm whitespace-pre-line text-fg-muted">{review.text}</span>
            ) : null}
          </span>
        ) : null}
        <span className="text-xs text-fg-faint">
          {tip.confirmedAt.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {tip.unmatched ? <span className="eyebrow rounded-full border border-line px-2 py-0.5">late</span> : null}
        {link ? (
          <a href={link} target="_blank" rel="noreferrer" className="mono-amount text-xs text-accent">
            {shorten(tip.txHash)}
          </a>
        ) : (
          <span className="mono-amount text-xs text-fg-muted">{shorten(tip.txHash)}</span>
        )}
      </span>
    </li>
  );
}

function ShareLine({ item, network }: { item: PoolShareWithTip; network: "mainnet" | "testnet" }) {
  const { share, tip } = item;
  const asset = { chain: tip.chain, symbol: tip.assetSymbol, decimals: tip.decimals, stable: false };
  const link = txUrl(tip.chain, tip.txHash, network);
  return (
    <li className="flex items-center justify-between gap-3 border-t border-line py-3 first:border-t-0">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="mono-amount text-lg">
          {formatAmount({ asset, minor: share.amountMinor })}{" "}
          <span className="text-sm text-fg-muted">{tip.assetSymbol}</span>
        </span>
        <span className="text-xs text-fg-faint">
          {tip.confirmedAt.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}
        </span>
      </span>
      {link ? (
        <a href={link} target="_blank" rel="noreferrer" className="mono-amount shrink-0 text-xs text-accent">
          {shorten(tip.txHash)}
        </a>
      ) : (
        <span className="mono-amount shrink-0 text-xs text-fg-muted">{shorten(tip.txHash)}</span>
      )}
    </li>
  );
}

function WalletLine({ chain, name, wallet }: { chain: string; name: string; wallet: WalletRow | undefined }) {
  if (chain !== "ton") {
    return (
      <li className="flex items-center justify-between gap-3 border-t border-line py-3 first:border-t-0">
        <span>{name}</span>
        <span className="text-sm text-fg-faint">soon</span>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 border-t border-line py-3 first:border-t-0">
      <div className="flex items-center justify-between gap-3">
        <span>{name}</span>
        {wallet ? <UnlinkWallet chain="ton" /> : null}
      </div>
      {wallet ? (
        <div className="flex items-center justify-between gap-3">
          <code className="mono-amount truncate">{shorten(wallet.address)}</code>
          {wallet.verifiedAt ? (
            <span className="flex shrink-0 items-center gap-2">
              <span className="status-dot" aria-hidden="true" />
              <span className="eyebrow">verified</span>
            </span>
          ) : null}
        </div>
      ) : (
        <LinkTonWallet />
      )}
    </li>
  );
}

export default async function StaffCabinetPage({ searchParams }: PageProps) {
  const origin = appOrigin();
  const { error } = await searchParams;
  const errorKey = typeof error === "string" ? error : undefined;

  const session = await getSession();
  const profile = session && session.staffId !== null ? await findStaffById(getDb(), session.staffId) : null;
  if (!profile) return <SignIn origin={origin} error={errorKey} />;

  const { staff, venue, wallets } = profile;
  const db = getDb();
  const [tips, team] = await Promise.all([listTipsForStaff(db, staff.id), findTeamForVenue(db, venue.id)]);
  const shares = team !== null ? await listPoolSharesForStaff(db, staff.id) : [];
  const tipUrl = `${origin}/t/${venue.slug}/${staff.slug}`;
  const qrDataUrl = await toDataURL(tipUrl, { width: 512, margin: 0, color: { dark: "#07090e", light: "#ffffff" } });

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-7 px-4 pt-8 pb-10">
      <header className="flex flex-col items-center gap-4 text-center">
        <p className="eyebrow reveal" style={step(0)}>
          {venue.name}
          {venue.city ? ` · ${venue.city}` : ""}
        </p>
        <div className="avatar reveal" style={step(1)} aria-hidden="true">
          {initials(staff.displayName)}
        </div>
        <div className="reveal flex flex-col gap-1" style={step(2)}>
          <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">{staff.displayName}</h1>
          {staff.role ? <p className="text-fg-muted">{staff.role}</p> : null}
        </div>
      </header>

      <section className="card reveal flex flex-col items-center gap-5 p-5" style={step(3)}>
        <h2 className="eyebrow self-start">Your tip link</h2>
        <div className="qr-frame">
          <Image unoptimized src={qrDataUrl} alt="QR code of your tip link" width={160} height={160} className="block h-40 w-40" />
        </div>
        <div className="flex w-full flex-col rounded-2xl border border-line bg-black/30">
          <CopyButton label="Link" value={tipUrl} display={tipUrl.replace(/^https?:\/\//, "")} />
        </div>
      </section>

      <section className="card reveal flex flex-col gap-2 p-5" style={step(4)}>
        <h2 className="font-display text-xl font-700">Wallets</h2>
        <TonConnectProvider manifestUrl={`${origin}/tonconnect-manifest.json`}>
          <ul className="flex flex-col">
            {listAdapters().map((adapter) => (
              <WalletLine
                key={adapter.chain}
                chain={adapter.chain}
                name={adapter.displayName}
                wallet={wallets.find((w) => w.chain === adapter.chain)}
              />
            ))}
          </ul>
        </TonConnectProvider>
      </section>

      <section className="card reveal flex flex-col gap-2 p-5" style={step(5)}>
        <h2 className="font-display text-xl font-700">Recent tips</h2>
        {tips.length === 0 ? (
          <p className="text-fg-muted">No tips yet. Put your QR on the table.</p>
        ) : (
          <ul className="flex flex-col">
            {tips.map((item) => (
              <TipLine key={item.tip.id} item={item} network={chainNetwork(item.tip.chain)} />
            ))}
          </ul>
        )}
      </section>

      {team !== null ? (
        <section className="card reveal flex flex-col gap-2 p-5" style={step(6)}>
          <h2 className="font-display text-xl font-700">Team shares</h2>
          {staff.poolShare === 0 ? (
            <p className="text-fg-muted">You are not in the pool.</p>
          ) : (
            <p className="text-fg-muted">
              Your weight in the pool: <span className="mono-amount">{staff.poolShare}</span>
            </p>
          )}
          {shares.length === 0 ? (
            <p className="text-fg-muted">No team tips yet.</p>
          ) : (
            <ul className="flex flex-col">
              {shares.map((item) => (
                <ShareLine key={item.share.id} item={item} network={chainNetwork(item.tip.chain)} />
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <form action="/api/auth/logout" method="post" className="reveal flex justify-center" style={step(7)}>
        <button type="submit" className="btn-text">
          Sign out
        </button>
      </form>
    </main>
  );
}
