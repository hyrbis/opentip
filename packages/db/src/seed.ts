import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getAdapter } from "@opentip/chains";
import * as schema from "./schema";
import { staff, venues, wallets } from "./schema";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const rawAddress = process.env.SEED_TON_ADDRESS;
  if (!url) fail("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  if (!rawAddress) fail("SEED_TON_ADDRESS is not set. Put a TON wallet address in .env.");

  const ton = getAdapter("ton");
  if (!ton.validateAddress(rawAddress)) fail(`SEED_TON_ADDRESS is not a valid TON address: ${rawAddress}`);
  const address = ton.normalizeAddress(rawAddress);

  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });
  try {
    const venue = { slug: "demo-cafe", name: "Demo Cafe", city: "Belgrade", defaultChain: "ton" as const };
    await db
      .insert(venues)
      .values({ id: "venue_demo", ...venue })
      .onConflictDoUpdate({ target: venues.id, set: venue });

    const person = { venueId: "venue_demo", slug: "anna", displayName: "Anna", role: "Barista", active: true };
    await db
      .insert(staff)
      .values({ id: "staff_anna", ...person })
      .onConflictDoUpdate({ target: staff.id, set: person });

    const wallet = { staffId: "staff_anna", chain: "ton" as const, address };
    await db
      .insert(wallets)
      .values({ id: "wallet_anna_ton", ...wallet })
      .onConflictDoUpdate({ target: wallets.id, set: wallet });
  } finally {
    await client.end();
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  console.log(`Seeded demo venue. Guest page: ${origin}/t/demo-cafe/anna`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
