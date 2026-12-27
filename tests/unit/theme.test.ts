import { describe, expect, it } from "vitest";
import { defaultPreference, parsePreference, themes } from "../../src/theme";

describe("theme engine", () => {
  it("registers all four glass skins", () => {
    expect(themes.size).toBe(4);
    expect(themes.has("glass-light")).toBe(true);
    expect(themes.has("glass-dark")).toBe(true);
    expect(themes.has("warm-glass")).toBe(true);
    expect(themes.has("nature-glass")).toBe(true);
  });

  it("parses valid preferences and falls back safely on invalid input", () => {
    expect(parsePreference(null)).toEqual(defaultPreference);
    expect(parsePreference("{broken")).toEqual(defaultPreference);
    expect(
      parsePreference(JSON.stringify({ skin: "missing", appearance: "dark" })),
    ).toEqual({ skin: "glass-light", appearance: "dark" });
    expect(
      parsePreference(
        JSON.stringify({ skin: "nature-glass", appearance: "light" }),
      ),
    ).toEqual({ skin: "nature-glass", appearance: "light" });
  });
});
