import { reactive, ref } from "vue";
import glassLight from "./themes/glass-light.json";
import glassDark from "./themes/glass-dark.json";
import warmGlass from "./themes/warm-glass.json";
import natureGlass from "./themes/nature-glass.json";

export const appearances = ["system", "light", "dark"] as const;
export type Appearance = (typeof appearances)[number];

export interface Preference {
  skin: string;
  appearance: Appearance;
}

export type ThemeSkin = typeof glassLight;

export const defaultPreference: Preference = {
  skin: glassLight.id,
  appearance: "system",
};

export const themes = new Map<string, ThemeSkin>(
  [glassLight, glassDark, warmGlass, natureGlass].map((skin) => [
    skin.id,
    skin,
  ]),
);

const STORAGE_KEY = "learnflow.appearance.v1";

export const preference = reactive<Preference>({ ...defaultPreference });
export const themeMessage = ref("");

export function parsePreference(raw: string | null): Preference {
  if (!raw) return { ...defaultPreference };
  try {
    const value = JSON.parse(raw) as Partial<Preference> | null;
    if (!value || !appearances.includes(value.appearance as Appearance)) {
      return { ...defaultPreference };
    }
    return {
      skin:
        typeof value.skin === "string" && themes.has(value.skin)
          ? value.skin
          : defaultPreference.skin,
      appearance: value.appearance as Appearance,
    };
  } catch {
    return { ...defaultPreference };
  }
}

function getMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  return window.matchMedia("(prefers-color-scheme: dark)");
}

function applyTheme() {
  const media = getMediaQuery();
  const mode =
    preference.appearance === "system"
      ? media?.matches
        ? "dark"
        : "light"
      : preference.appearance;
  const skin = themes.get(preference.skin) ?? glassLight;
  const root = document.documentElement;
  root.style.colorScheme = mode;
  for (const [token, value] of Object.entries(skin.palette[mode])) {
    root.style.setProperty(`--${token}`, value);
  }
}

export function initTheme() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    Object.assign(preference, parsePreference(raw));
  } catch {
    Object.assign(preference, defaultPreference);
  }
  applyTheme();
  getMediaQuery()?.addEventListener("change", applyTheme);
}

export function saveTheme(next: Preference) {
  Object.assign(preference, next);
  applyTheme();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preference));
    themeMessage.value = "外观已保存到本机。";
  } catch {
    themeMessage.value = "外观保存失败，请重试。";
  }
}
