import { describe, expect, it } from "vitest";
import { parseReview, REVIEW_TEXT_MAX } from "../review";

describe("parseReview", () => {
  it("accepts a rating with text", () => {
    expect(parseReview({ rating: 5, text: "  Great coffee\nand smile  " })).toEqual({
      ok: true,
      rating: 5,
      text: "Great coffee\nand smile",
    });
  });

  it("accepts a rating without text", () => {
    expect(parseReview({ rating: 1 })).toEqual({ ok: true, rating: 1, text: null });
  });

  it.each([0, 6, 3.5, "4"])("rejects rating %s", (rating) => {
    expect(parseReview({ rating })).toEqual({ ok: false, error: "rating" });
  });

  it("rejects text longer than the limit", () => {
    expect(parseReview({ rating: 4, text: "a".repeat(REVIEW_TEXT_MAX + 1) })).toEqual({ ok: false, error: "text" });
  });

  it("accepts text at the limit", () => {
    expect(parseReview({ rating: 4, text: "a".repeat(REVIEW_TEXT_MAX) })).toMatchObject({ ok: true });
  });

  it("turns whitespace-only text into null", () => {
    expect(parseReview({ rating: 3, text: "   \n\t " })).toEqual({ ok: true, rating: 3, text: null });
  });

  it("removes control characters except new lines", () => {
    expect(parseReview({ rating: 3, text: "a\u0000b\tc\nd\u007f" })).toEqual({ ok: true, rating: 3, text: "abc\nd" });
  });

  it("rejects text that is not a string", () => {
    expect(parseReview({ rating: 3, text: 42 })).toEqual({ ok: false, error: "text" });
  });

  it("rejects a body that is not an object", () => {
    expect(parseReview(null)).toEqual({ ok: false, error: "rating" });
  });
});
