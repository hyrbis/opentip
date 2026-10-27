import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "./session";

/** How long a wallet has to sign the payload. */
const PAYLOAD_TTL_SECONDS = 15 * 60;

function mac(issuedAt: string): string {
  return createHmac("sha256", sessionSecret()).update(issuedAt).digest("hex").slice(0, 16);
}

/** Stateless TON Connect proof payload: "<unix seconds>.<hmac prefix>". */
export function issuePayload(): string {
  const issuedAt = String(Math.floor(Date.now() / 1000));
  return `${issuedAt}.${mac(issuedAt)}`;
}

/** True when the server issued this payload less than 15 minutes ago. */
export function acceptPayload(payload: string, now = Date.now()): boolean {
  const match = /^(\d+)\.([0-9a-f]{16})$/.exec(payload);
  if (!match) return false;
  const issuedAt = match[1]!;
  const given = match[2]!;
  const expected = Buffer.from(mac(issuedAt), "utf8");
  if (!timingSafeEqual(Buffer.from(given, "utf8"), expected)) return false;
  const age = Math.floor(now / 1000) - Number(issuedAt);
  return age >= 0 && age <= PAYLOAD_TTL_SECONDS;
}
