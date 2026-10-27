import { NextResponse } from "next/server";
import { bindTelegram, findStaffByInviteCode, findStaffByTelegramId } from "@opentip/db";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";
import { verifyTelegramLogin } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Telegram Login Widget redirects here. With `code`, the call binds the Telegram
 * account to the invited staff row. Without it, the call signs in an already bound account.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const redirect = (path: string) => NextResponse.redirect(new URL(path, origin));
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    // `code` is ours, not Telegram's. It must not enter the data-check string.
    const { code, ...widget } = params;

    const user = verifyTelegramLogin(widget, process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "");
    if (!user) return redirect("/me?error=auth");

    const db = getDb();
    let staffId: string;
    if (code) {
      const invited = await findStaffByInviteCode(db, code);
      if (!invited) return redirect("/me?error=invite");
      const bound = invited.staff.telegramId;
      if (bound !== null && bound !== user.id) return redirect("/me?error=taken");
      await bindTelegram(db, invited.staff.id, user.id, {
        ...(user.photoUrl !== undefined ? { avatarUrl: user.photoUrl } : {}),
      });
      staffId = invited.staff.id;
    } else {
      const known = await findStaffByTelegramId(db, user.id);
      if (!known) return redirect("/me?error=unknown");
      staffId = known.staff.id;
    }

    const response = redirect("/me");
    response.cookies.set(SESSION_COOKIE, createSession(staffId, user.id), sessionCookieOptions);
    return response;
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
