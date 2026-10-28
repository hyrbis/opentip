export const REVIEW_TEXT_MAX = 500;

export type ReviewInput = { rating: number; text?: string };

export type ParsedReview = { ok: true; rating: number; text: string | null } | { ok: false; error: "rating" | "text" };

// C0 controls except "\n", DEL and C1 controls.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g;

/** Returns a normalized review or an error key: "rating" | "text". */
export function parseReview(input: unknown): ParsedReview {
  if (typeof input !== "object" || input === null) return { ok: false, error: "rating" };
  const { rating, text } = input as Record<string, unknown>;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: "rating" };
  }
  if (text === undefined || text === null) return { ok: true, rating, text: null };
  if (typeof text !== "string") return { ok: false, error: "text" };
  const clean = text.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").trim();
  if (clean.length > REVIEW_TEXT_MAX) return { ok: false, error: "text" };
  return { ok: true, rating, text: clean === "" ? null : clean };
}
