import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { CSSProperties } from "react";
import { listVenuesByOwner } from "@opentip/db";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { getSession } from "@/lib/session";
import { telegramBotUsername } from "@/lib/telegram";
import { TelegramLogin } from "../me/telegram-login";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Venue admin · OpenTip" };

interface PageProps {
  searchParams: Promise<{ error?: string | string[] }>;
}

const ERRORS: Record<string, string> = {
  claim: "This claim link is not valid.",
  taken: "This venue belongs to another Telegram account.",
  auth: "Telegram sign-in failed. Try again.",
};

const step = (i: number) => ({ "--i": i }) as CSSProperties;

function SignIn({ origin, error }: { origin: string; error: string | undefined }) {
  const message = error ? ERRORS[error] : undefined;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-7 px-4 pt-8 pb-10">
      <header className="reveal flex flex-col items-center gap-2 text-center" style={step(0)}>
        <p className="eyebrow">OpenTip for venues</p>
        <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">Venue sign-in</h1>
        <p className="text-fg-muted">Manage your staff and print QR cards.</p>
      </header>
      <section className="card reveal flex flex-col items-center gap-4 p-6" style={step(1)}>
        <TelegramLogin botUsername={telegramBotUsername()} authUrl={`${origin}/api/auth/telegram`} />
        {message ? <p className="text-center text-sm text-danger">{message}</p> : null}
      </section>
    </main>
  );
}

function SignOut({ index }: { index: number }) {
  return (
    <form action="/api/auth/logout" method="post" className="reveal flex justify-center" style={step(index)}>
      <button type="submit" className="btn-text">
        Sign out
      </button>
    </form>
  );
}

export default async function AdminPage({ searchParams }: PageProps) {
  const origin = appOrigin();
  const { error } = await searchParams;
  const errorKey = typeof error === "string" ? error : undefined;

  const session = await getSession();
  if (!session) return <SignIn origin={origin} error={errorKey} />;

  const owned = await listVenuesByOwner(getDb(), session.telegramId);
  const only = owned.length === 1 ? owned[0] : undefined;
  if (only) redirect(`/admin/${only.slug}`);

  const message = errorKey ? ERRORS[errorKey] : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-7 px-4 pt-8 pb-10">
      <header className="reveal flex flex-col items-center gap-2 text-center" style={step(0)}>
        <p className="eyebrow">OpenTip for venues</p>
        <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">Your venues</h1>
      </header>
      <section className="card reveal flex flex-col gap-2 p-5" style={step(1)}>
        {owned.length === 0 ? (
          <p className="text-center text-fg-muted">You do not manage any venue yet. Ask for a claim link.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {owned.map((venue) => (
              <li key={venue.id}>
                <Link href={`/admin/${venue.slug}`} className="flex items-center justify-between gap-3 py-3">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-display text-lg font-700">{venue.name}</span>
                    {venue.city ? <span className="text-sm text-fg-muted">{venue.city}</span> : null}
                  </span>
                  <span className="text-accent" aria-hidden="true">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {message ? <p className="text-center text-sm text-danger">{message}</p> : null}
      </section>
      <SignOut index={2} />
    </main>
  );
}
