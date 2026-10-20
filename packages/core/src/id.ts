const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"; // base58

/** Short URL-safe id. 12 base58 chars ~ 70 bits of entropy. */
export function shortId(length = 12, random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return out;
}

export const INTENT_ID_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{12}$/;
