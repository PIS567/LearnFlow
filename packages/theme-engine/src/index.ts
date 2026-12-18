import light from "../../../themes/glass-light/theme.json";
import dark from "../../../themes/glass-dark/theme.json";
import warm from "../../../themes/warm-glass/theme.json";
import nature from "../../../themes/nature-glass/theme.json";

import organic from "../../../themes/nature-organic/theme.json";
import tokens from "../../ui-tokens/tokens.json";
export const appearances = ["system", "light", "dark"] as const;
export type Appearance = (typeof appearances)[number];
export interface Preference {
  skin: string;
  appearance: Appearance;
}
export const fallback: Preference = {
  skin: tokens.preference.fallbackSkin,
  appearance: "system",
};
export const defaults: Preference = {
  skin: tokens.preference.defaultSkin,
  appearance: tokens.preference.defaultAppearance as Appearance,
};
type Skin = typeof light;
export function registerThemes(candidates: Skin[]) {
  const registry = new Map<string, Skin>();
  for (const skin of candidates) {
    if (!skin?.id || !skin.label || skin.version !== 1 || registry.has(skin.id))
      continue;
    if (
      (["light", "dark"] as const).every((mode) =>
        (
          Object.keys(
            light.palette.light,
          ) as (keyof typeof light.palette.light)[]
        ).every((key) => {
          const value = skin.palette?.[mode]?.[key];
          return (
            typeof value === "string" &&
            (light.palette.light[key].startsWith("#")
              ? /^#[0-9a-f]{6}$/i.test(value)
              : value.length > 0)
          );
        }),
      )
    )
      registry.set(skin.id, skin);
  }
  return registry;
}
export const themes = registerThemes([light, dark, warm, nature, organic]);
export function parsePreference(
  raw: string | null,
  initial: Preference = defaults,
) {
  if (raw === null)
    return themes.has(initial.skin) ? { ...initial } : { ...fallback };
  const value = JSON.parse(raw);
  if (!value || !appearances.includes(value.appearance))
    throw new Error("invalid preference");
  return {
    skin: themes.has(value.skin) ? String(value.skin) : fallback.skin,
    appearance: value.appearance as Appearance,
  };
}
