import { reactive, ref } from "vue";
import {
  defaults,
  parsePreference,
  themes,
  type Preference,
} from "@learnflow/theme-engine";
const key = "learnflow.appearance.v1";
export const preference = reactive({ ...defaults });
export const themeMessage = ref("");
const media = window.matchMedia("(prefers-color-scheme: dark)");
function apply() {
  const mode =
    preference.appearance === "system"
      ? media.matches
        ? "dark"
        : "light"
      : preference.appearance;
  const root = document.documentElement;
  root.style.colorScheme = mode;
  for (const [key, value] of Object.entries(
    themes.get(preference.skin)!.palette[mode],
  ))
    root.style.setProperty("--" + key, value);
}
export function initTheme() {
  try {
    const raw = localStorage.getItem(key);
    Object.assign(preference, parsePreference(raw));
    if (raw && JSON.parse(raw).skin !== preference.skin)
      themeMessage.value = "主题不可用，已恢复默认皮肤。";
  } catch {
    themeMessage.value = "外观偏好不可用，已采用默认外观。";
  }
  apply();
  media.addEventListener("change", apply);
}
export function saveTheme(next: Preference) {
  Object.assign(preference, next);
  apply();
  try {
    localStorage.setItem(key, JSON.stringify(preference));
    themeMessage.value = "外观已保存到本机。";
  } catch {
    themeMessage.value = "外观保存失败，请重试。";
  }
}
