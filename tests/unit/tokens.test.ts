import { expect, test } from "vitest";
import tokens from "@learnflow/ui-tokens/tokens.json";
import theme from "../../themes/nature-organic/theme.json";

test("the default skin supplies foreground, surface and focus colors for both appearances", () => {
  expect(tokens.preference.defaultSkin).toBe(theme.id);
  for (const palette of Object.values(theme.palette)) {
    for (const color of [palette.text, palette.surface, palette.focus]) {
      expect(color).toMatch(/^#[\da-f]{6}$/i);
    }
    expect(palette.text).not.toBe(palette.surface);
  }
});
