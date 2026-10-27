import { findVenueForOwner, type VenueRow } from "@opentip/db";
import { getDb } from "./db";
import { getSession, type Session } from "./session";

/** Session and venue when the signed-in Telegram account owns the venue. Otherwise null. */
export async function requireOwner(slug: string): Promise<{ session: Session; venue: VenueRow } | null> {
  const session = await getSession();
  if (!session) return null;
  const venue = await findVenueForOwner(getDb(), slug, session.telegramId);
  return venue ? { session, venue } : null;
}
