import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { findVenueByClaimCode } from "@opentip/db";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { telegramBotUsername } from "@/lib/telegram";
import { TelegramLogin } from "../../me/telegram-login";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Claim venue · OpenTip" };

interface PageProps {
  params: Promise<{ code: string }>;
}

const step = (i: number) => ({ "--i": i }) as CSSProperties;

export default async function ClaimPage({ params }: PageProps) {
  const { code } = await params;
  const venue = await findVenueByClaimCode(getDb(), code);
  if (!venue) notFound();

  const origin = appOrigin();
  const claimed = venue.ownerTelegramId !== null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-7 px-4 pt-8 pb-10">
      <header className="reveal flex flex-col items-center gap-2 text-center" style={step(0)}>
        <p className="eyebrow">Venue admin</p>
        <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">Claim {venue.name}</h1>
        {claimed ? null : <p className="text-fg-muted">Sign in with Telegram to manage this venue.</p>}
      </header>
      <section className="card reveal flex flex-col items-center gap-4 p-6" style={step(1)}>
        {claimed ? (
          <>
            <p className="text-center text-fg-muted">This venue is already claimed.</p>
            <Link href="/admin" className="btn-ghost">
              Go to venue admin
            </Link>
          </>
        ) : (
          <TelegramLogin
            botUsername={telegramBotUsername()}
            authUrl={`${origin}/api/auth/telegram?claim=${encodeURIComponent(code)}`}
          />
        )}
      </section>
    </main>
  );
}
