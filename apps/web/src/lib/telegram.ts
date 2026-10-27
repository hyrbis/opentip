import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export interface TelegramUser {
  id: bigint;
  firstName: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
}

const MAX_AGE_SECONDS = 24 * 3600;

/**
 * Checks the data the Telegram Login Widget sends (core.telegram.org/widgets/login).
 * Pass only the widget fields: remove own query params such as `code` first.
 * Returns null when the hash does not match or the login is older than 24 hours.
 */
export function verifyTelegramLogin(
  params: Record<string, string>,
  botToken: string,
  now = Date.now(),
): TelegramUser | null {
  const { hash, ...fields } = params;
  if (!hash || !botToken) return null;

  const dataCheckString = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join("\n");
  const secretKey = createHash("sha256").update(botToken).digest();
  const expected = Buffer.from(createHmac("sha256", secretKey).update(dataCheckString).digest("hex"), "utf8");
  const given = Buffer.from(hash, "utf8");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  const authDate = Number(fields.auth_date);
  if (!Number.isInteger(authDate) || Math.floor(now / 1000) - authDate > MAX_AGE_SECONDS) return null;

  const id = fields.id;
  const firstName = fields.first_name;
  if (!id || !/^\d+$/.test(id) || firstName === undefined) return null;

  return {
    id: BigInt(id),
    firstName,
    ...(fields.last_name !== undefined ? { lastName: fields.last_name } : {}),
    ...(fields.username !== undefined ? { username: fields.username } : {}),
    ...(fields.photo_url !== undefined ? { photoUrl: fields.photo_url } : {}),
  };
}

/** Bot username for the Login Widget. Empty when sign-in is not configured. */
export function telegramBotUsername(): string {
  return process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") ?? "";
}
