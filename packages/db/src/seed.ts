import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getAdapter } from "@opentip/chains";
import type { ChainId } from "@opentip/core";
import * as schema from "./schema";
import { staff, venues, wallets } from "./schema";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) fail("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  if (!process.env.SEED_TON_ADDRESS) fail("SEED_TON_ADDRESS is not set. Put a TON wallet address in .env.");

  // One wallet per chain. TON is required, the others are optional.
  const seedWallets: Array<{ chain: ChainId; env: string }> = [
    { chain: "ton", env: "SEED_TON_ADDRESS" },
    { chain: "tron", env: "SEED_TRON_ADDRESS" },
    { chain: "base", env: "SEED_EVM_ADDRESS" },
    { chain: "solana", env: "SEED_SOLANA_ADDRESS" },
  ];
  const resolved = seedWallets.flatMap(({ chain, env }) => {
    const raw = process.env[env];
    if (!raw) return [];
    const adapter = getAdapter(chain);
    if (!adapter.validateAddress(raw)) fail(`${env} is not a valid ${adapter.displayName} address: ${raw}`);
    return [{ chain, address: adapter.normalizeAddress(raw) }];
  });

  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });
  try {
    const venue = {
      slug: "demo-cafe",
      name: "Demo Cafe",
      city: "Belgrade",
      defaultChain: "ton" as const,
      claimCode: "demo-venue",
    };
    await db
      .insert(venues)
      .values({ id: "venue_demo", ...venue })
      .onConflictDoUpdate({ target: venues.id, set: venue });

    const person = {
      venueId: "venue_demo",
      slug: "anna",
      displayName: "Anna",
      role: "Barista",
      inviteCode: "demo-anna",
      active: true,
    };
    await db
      .insert(staff)
      .values({ id: "staff_anna", ...person })
      .onConflictDoUpdate({ target: staff.id, set: person });

    for (const { chain, address } of resolved) {
      const wallet = { staffId: "staff_anna", chain, address };
      await db
        .insert(wallets)
        .values({ id: `wallet_anna_${chain}`, ...wallet })
        .onConflictDoUpdate({ target: [wallets.staffId, wallets.chain], set: wallet });
    }
  } finally {
    await client.end();
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const chains = resolved.map((w) => w.chain).join(", ");
  console.log(`Seeded demo venue with wallets on ${chains}. Guest page: ${origin}/t/demo-cafe/anna`);
  console.log(`Staff join link: ${origin}/join/demo-anna`);
  console.log(`Venue claim link: ${origin}/claim/demo-venue`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
