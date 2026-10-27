import { NextResponse } from "next/server";
import {
  bindTelegram,
  bindVenueOwner,
  findStaffByInviteCode,
  findStaffByTelegramId,
  findVenueByClaimCode,
  listVenuesByOwner,
} from "@opentip/db";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";
import { verifyTelegramLogin } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Telegram Login Widget redirects here.
 * With `claim`, the call makes the Telegram account the owner of the venue.
 * With `code`, the call binds the Telegram account to the invited staff row.
 * With neither, the call signs in a known staff member or venue owner.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const redirect = (path: string) => NextResponse.redirect(new URL(path, origin));
  const signIn = (path: string, telegramId: bigint, staffId: string | null) => {
    const response = redirect(path);
    response.cookies.set(SESSION_COOKIE, createSession(telegramId, staffId), sessionCookieOptions);
    return response;
  };
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    // `code` and `claim` are ours, not Telegram's. They must not enter the data-check string.
    const { code, claim, ...widget } = params;

    const user = verifyTelegramLogin(widget, process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "");
    if (!user) return redirect(claim ? "/admin?error=auth" : "/me?error=auth");

    const db = getDb();
    if (claim) {
      const venue = await findVenueByClaimCode(db, claim);
      if (!venue) return redirect("/admin?error=claim");
      const owner = venue.ownerTelegramId;
      if (owner !== null && owner !== user.id) return redirect("/admin?error=taken");
      await bindVenueOwner(db, venue.id, user.id);
      const known = await findStaffByTelegramId(db, user.id);
      return signIn(`/admin/${venue.slug}`, user.id, known?.staff.id ?? null);
    }

    if (code) {
      const invited = await findStaffByInviteCode(db, code);
      if (!invited) return redirect("/me?error=invite");
      const bound = invited.staff.telegramId;
      if (bound !== null && bound !== user.id) return redirect("/me?error=taken");
      await bindTelegram(db, invited.staff.id, user.id, {
        ...(user.photoUrl !== undefined ? { avatarUrl: user.photoUrl } : {}),
      });
      return signIn("/me", user.id, invited.staff.id);
    }

    const known = await findStaffByTelegramId(db, user.id);
    const owned = await listVenuesByOwner(db, user.id);
    if (!known && owned.length === 0) return redirect("/me?error=unknown");
    return signIn(known ? "/me" : "/admin", user.id, known?.staff.id ?? null);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
