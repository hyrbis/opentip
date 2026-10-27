/** Lower-case letters and their Latin form. Upper case is derived from this table. */
const LATIN: Record<string, string> = {
  // Serbian and Croatian Latin
  č: "c",
  ć: "c",
  đ: "dj",
  š: "s",
  ž: "z",
  // German, French, Spanish
  à: "a",
  á: "a",
  â: "a",
  ä: "a",
  é: "e",
  è: "e",
  ê: "e",
  ë: "e",
  í: "i",
  ì: "i",
  î: "i",
  ï: "i",
  ó: "o",
  ò: "o",
  ô: "o",
  ö: "o",
  ú: "u",
  ù: "u",
  û: "u",
  ü: "u",
  ñ: "n",
  ç: "c",
  ß: "ss",
  // Cyrillic: Russian and Serbian
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  ђ: "dj",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  ј: "j",
  к: "k",
  л: "l",
  љ: "lj",
  м: "m",
  н: "n",
  њ: "nj",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  ћ: "c",
  у: "u",
  ф: "f",
  х: "h",
  ц: "c",
  ч: "ch",
  џ: "dz",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

const capitalize = (value: string): string => (value ? value[0]!.toUpperCase() + value.slice(1) : value);

/**
 * Transliterates text to printable ASCII. Standard PDF fonts cover only this range.
 * Upper-case letters give a capitalized form ("Ж" -> "Zh"). Other characters become "?".
 */
export function toLatin(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code <= 0x7e) {
      out += char;
      continue;
    }
    const direct = LATIN[char];
    if (direct !== undefined) {
      out += direct;
      continue;
    }
    const lower = char.toLowerCase();
    const mapped = lower !== char ? LATIN[lower] : undefined;
    out += mapped !== undefined ? capitalize(mapped) : "?";
  }
  return out;
}

const SLUG_MAX = 40;

/** Builds a URL slug from a name. Returns "" when nothing usable remains. */
export function slugify(name: string): string {
  const base = toLatin(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, SLUG_MAX).replace(/^-+|-+$/g, "");
}
