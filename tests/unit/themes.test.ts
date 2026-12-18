import { describe, it, expect } from "vitest";
import {
  themes,
  registerThemes,
  parsePreference,
} from "../../packages/theme-engine/src";
function luminance(color: string) {
  const c = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
describe.each([...themes.values()])("$label", (skin) => {
  it.each(["light", "dark"] as const)("%s semantic contrast", (mode) => {
    const p = skin.palette[mode];
    for (const bg of [p.canvas, p.surface, p.surfaceSubtle]) {
      for (const fg of [
        p.text,
        p.textMuted,
        p.action,
        p.success,
        p.warning,
        p.danger,
      ])
        expect(contrast(bg, fg)).toBeGreaterThanOrEqual(4.5);
      for (const fg of [p.focus, p.controlBorder])
        expect(contrast(bg, fg)).toBeGreaterThanOrEqual(3);
    }
    for (const bg of [p.action, p.actionHover])
      expect(contrast(bg, p.onAction)).toBeGreaterThanOrEqual(4.5);
  });
});
it("rejects incomplete palettes and resolves unknown skins to the default", () => {
  expect([...themes.keys()]).toEqual([
    "glass-light",
    "glass-dark",
    "warm-glass",
    "nature-glass",
    "nature-organic",
  ]);
  const skin = themes.get("warm-glass")!;
  expect(
    registerThemes([
      {
        ...skin,
        palette: { ...skin.palette, dark: { ...skin.palette.dark, text: "" } },
      },
    ]).size,
  ).toBe(0);
  expect(parsePreference('{"skin":"old","appearance":"dark"}')).toEqual({
    skin: "glass-light",
    appearance: "dark",
  });
});

it("keeps explicit choices independent of the installation default", () => {
  expect(parsePreference(null)).toEqual({
    skin: "nature-organic",
    appearance: "system",
  });
  expect(
    parsePreference(null, { skin: "glass-light", appearance: "system" }).skin,
  ).toBe("glass-light");
  for (const skin of themes.keys())
    for (const appearance of ["light", "dark", "system"]) {
      const choice = { skin, appearance };
      expect(parsePreference(JSON.stringify(choice))).toEqual(choice);
    }
});
