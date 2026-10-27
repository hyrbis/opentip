import { formatAmount, type ChainId } from "@opentip/core";
import { listTipsToNotify, markTipNotified, type Db, type TipToNotify } from "@opentip/db";

export interface NotifyDeps {
  db: Db;
  fetch: typeof fetch;
  /** Telegram bot token. The caller skips notify() when the token is empty. */
  botToken: string;
  explorerUrl: (chain: ChainId, txHash: string) => string | undefined;
  log: (line: string) => void;
  now?: () => Date;
}

export interface NotifyStats {
  sent: number;
  failed: number;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Builds the HTML text of the Telegram message for one tip. */
function messageText({ tip, venue }: TipToNotify, explorerUrl: NotifyDeps["explorerUrl"]): string {
  const asset = { chain: tip.chain, symbol: tip.assetSymbol, decimals: tip.decimals, stable: false };
  const amount = formatAmount({ asset, minor: tip.amountMinor });
  const lines = [
    `💸 <b>${escapeHtml(amount)} ${escapeHtml(tip.assetSymbol)}</b>`,
    `${escapeHtml(venue.name)}${tip.unmatched ? " · late payment" : ""}`,
  ];
  if (tip.feeMinor > 0n) lines.push("Guest covered the service fee.");
  const url = explorerUrl(tip.chain, tip.txHash);
  if (url !== undefined) lines.push(`<a href="${escapeHtml(url)}">View transaction</a>`);
  return lines.join("\n");
}

/** Reads the Telegram error description from the response body. Returns "" when the body has none. */
async function errorDescription(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { description?: unknown };
    return typeof body.description === "string" ? body.description : "";
  } catch {
    return "";
  }
}

/**
 * Sends one Telegram message per confirmed tip to the staff member.
 * A 4xx answer is final: the tip is marked so it is not retried forever.
 * A 5xx answer or a network error leaves the tip for the next pass.
 */
export async function notify(deps: NotifyDeps): Promise<NotifyStats> {
  const stats: NotifyStats = { sent: 0, failed: 0 };
  const rows = await listTipsToNotify(deps.db);
  const endpoint = `https://api.telegram.org/bot${deps.botToken}/sendMessage`;

  for (const row of rows) {
    const { tip, staff } = row;
    try {
      if (staff.telegramId === null) continue;
      const response = await deps.fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: staff.telegramId.toString(),
          text: messageText(row, deps.explorerUrl),
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      if (response.ok) {
        await markTipNotified(deps.db, tip.id, deps.now?.() ?? new Date());
        stats.sent += 1;
        continue;
      }
      deps.log(`notify ${tip.id}: telegram ${response.status} ${await errorDescription(response)}`.trimEnd());
      // The user blocked the bot or the chat is gone. A retry does not help.
      // 429 (rate limit) is temporary, so the tip waits for the next pass.
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        await markTipNotified(deps.db, tip.id, deps.now?.() ?? new Date());
      }
      stats.failed += 1;
    } catch (error) {
      stats.failed += 1;
      deps.log(`notify ${tip.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return stats;
}
