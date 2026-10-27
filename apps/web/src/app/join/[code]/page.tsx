import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { findStaffByInviteCode } from "@opentip/db";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { telegramBotUsername } from "@/lib/telegram";
import { TelegramLogin } from "../../me/telegram-login";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Join · OpenTip" };

interface PageProps {
  params: Promise<{ code: string }>;
}

const step = (i: number) => ({ "--i": i }) as CSSProperties;

export default async function JoinPage({ params }: PageProps) {
  const { code } = await params;
  const invited = await findStaffByInviteCode(getDb(), code);
  if (!invited) notFound();

  const origin = appOrigin();
  const { staff, venue } = invited;
  const claimed = staff.telegramId !== null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-7 px-4 pt-8 pb-10">
      <header className="reveal flex flex-col items-center gap-2 text-center" style={step(0)}>
        <p className="eyebrow">{venue.name}</p>
        <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">Join as {staff.displayName}</h1>
        {claimed ? null : <p className="text-fg-muted">Sign in with Telegram to claim this profile.</p>}
      </header>
      <section className="card reveal flex flex-col items-center gap-4 p-6" style={step(1)}>
        {claimed ? (
          <>
            <p className="text-center text-fg-muted">This profile is already claimed.</p>
            <Link href="/me" className="btn-ghost">
              Go to your page
            </Link>
          </>
        ) : (
          <TelegramLogin
            botUsername={telegramBotUsername()}
            authUrl={`${origin}/api/auth/telegram?code=${encodeURIComponent(code)}`}
          />
        )}
      </section>
    </main>
  );
}
