/** Five-star rating as text: filled "★" for the rating, empty "☆" for the rest. */
export function stars(rating: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return "★".repeat(filled) + "☆".repeat(5 - filled);
}
