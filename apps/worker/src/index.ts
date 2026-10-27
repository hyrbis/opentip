import { createDb } from "@opentip/db";
import { explorerUrl, treasuries, verifyContext } from "./context";
import { notify } from "./notify";
import { sweep } from "./sweep";

const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 5000);
/** Fee transfers are looked up with this overlap so a slow indexer cannot hide one. */
const FEE_OVERLAP_MS = 10 * 60 * 1000;

function log(line: string): void {
  console.log(`${new Date().toISOString()} ${line}`);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = createDb(url);
  const deps = { db, verifyContext, treasuries: treasuries(), log };

  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!botToken) log("notifications off: TELEGRAM_BOT_TOKEN is not set");

  log(`worker up, poll ${POLL_MS} ms, treasuries: ${deps.treasuries.map((t) => t.chain).join(", ") || "none"}`);

  let stop = false;
  const shutdown = () => {
    stop = true;
    log("stopping after the current pass");
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  let feesSince = new Date(Date.now() - FEE_OVERLAP_MS);
  while (!stop) {
    const started = Date.now();
    try {
      const stats = await sweep(deps, feesSince);
      feesSince = new Date(started - FEE_OVERLAP_MS);
      const n = botToken ? await notify({ db, fetch: globalThis.fetch, botToken, explorerUrl, log }) : { sent: 0, failed: 0 };
      const notified = n.sent + n.failed > 0 ? `, ${n.sent} notified` : "";
      if (stats.groups > 0 || stats.expired > 0 || stats.fees > 0 || stats.errors > 0 || notified) {
        log(`pass: ${stats.groups} wallets, ${stats.confirmed} confirmed, ${stats.late} late, ${stats.expired} expired, ${stats.fees} fees, ${stats.errors} errors${notified}`);
      }
    } catch (error) {
      log(`pass failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const wait = Math.max(0, POLL_MS - (Date.now() - started));
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
