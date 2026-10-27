import { NextResponse } from "next/server";
import { appOrigin } from "@/lib/origin";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Clears the session cookie and returns to the sign-in page. */
export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL("/me", appOrigin(request)), 303);
  response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
  return response;
}
