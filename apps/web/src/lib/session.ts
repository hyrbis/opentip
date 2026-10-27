import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "otp_session";
const SESSION_TTL_SECONDS = 30 * 24 * 3600;

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_TTL_SECONDS,
} as const;

/** A venue owner without a staff profile has `staffId: null`. */
export interface Session {
  telegramId: bigint;
  staffId: string | null;
}

/** Reads SESSION_SECRET on each call, so a missing value fails the request, not the import. */
export function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  return secret;
}

function mac(payloadB64: string): Buffer {
  return createHmac("sha256", sessionSecret()).update(payloadB64).digest();
}

/** Returns a signed cookie value: base64url(payload) "." base64url(hmac). */
export function createSession(telegramId: bigint, staffId: string | null): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = JSON.stringify({ telegramId: telegramId.toString(), staffId, exp });
  const payloadB64 = Buffer.from(payload, "utf8").toString("base64url");
  return `${payloadB64}.${mac(payloadB64).toString("base64url")}`;
}

/** Verifies the signature and the expiry. Returns null for any invalid value. */
export function readSession(value: string | undefined): Session | null {
  if (!value) return null;
  const [payloadB64, sigB64, extra] = value.split(".");
  if (!payloadB64 || !sigB64 || extra !== undefined) return null;
  const expected = mac(payloadB64);
  const given = Buffer.from(sigB64, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      staffId?: unknown;
      telegramId?: unknown;
      exp?: unknown;
    };
    const staffId = data.staffId;
    if (staffId !== null && typeof staffId !== "string") return null;
    if (typeof data.telegramId !== "string" || typeof data.exp !== "number") return null;
    if (data.exp < Math.floor(Date.now() / 1000)) return null;
    if (!/^\d+$/.test(data.telegramId)) return null;
    return { telegramId: BigInt(data.telegramId), staffId };
  } catch {
    return null;
  }
}

/** Session of the current request, for route handlers and server components. */
export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return readSession(store.get(SESSION_COOKIE)?.value);
}
