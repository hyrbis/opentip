import { describe, expect, it } from "vitest";
import { slugify, toLatin } from "../text";

describe("toLatin", () => {
  it("transliterates Serbian Latin", () => {
    expect(toLatin("Čeda Đorđević")).toBe("Ceda Djordjevic");
  });

  it("transliterates Cyrillic with capitalized digraphs", () => {
    expect(toLatin("Анна Жукова")).toBe("Anna Zhukova");
    expect(toLatin("Љиља Њего Ђорђе")).toBe("Ljilja Njego Djordje");
  });

  it("drops accents and replaces unknown characters", () => {
    expect(toLatin("Café Ø")).toBe("Cafe ?");
    expect(toLatin("Straße")).toBe("Strasse");
  });

  it("keeps printable ASCII", () => {
    expect(toLatin("Bar #1 (main)")).toBe("Bar #1 (main)");
  });
});

describe("slugify", () => {
  it("builds a slug from a name", () => {
    expect(slugify("Anna Petrović")).toBe("anna-petrovic");
    expect(slugify("  Жукова  ")).toBe("zhukova");
  });

  it("returns an empty string when nothing is usable", () => {
    expect(slugify("!!!")).toBe("");
  });

  it("caps the length at 40 characters without a trailing dash", () => {
    const slug = slugify(`${"a".repeat(39)} b`);
    expect(slug).toBe("a".repeat(39));
  });
});
