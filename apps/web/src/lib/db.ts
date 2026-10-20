import { createDb, type Db } from "@opentip/db";

const cache = globalThis as typeof globalThis & { __opentipDb?: Db };

/** Returns one shared database client. Creates it on first call, not at import time. */
export function getDb(): Db {
  if (!cache.__opentipDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    cache.__opentipDb = createDb(url);
  }
  return cache.__opentipDb;
}
