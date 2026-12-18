import { reactive, ref } from "vue";
import {
  defaults,
  fallback,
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
  root.dataset.skin = preference.skin;
  root.style.colorScheme = mode;
  for (const [key, value] of Object.entries(
    themes.get(preference.skin)!.palette[mode],
  ))
    root.style.setProperty("--" + key, value);
}
let initial = fallback;
let resolved = false,
  dirty = false;
export function resolveInstallation(isNew: boolean) {
  if (resolved) return;
  resolved = true;
  initial = isNew ? defaults : fallback;
  if (!dirty) readTheme();
}
export function readTheme() {
  dirty = false;
  themeMessage.value = "";

  try {
    const raw = localStorage.getItem(key);
    Object.assign(preference, parsePreference(raw, initial));
    if (raw && JSON.parse(raw).skin !== preference.skin)
      themeMessage.value = "主题不可用，已恢复默认皮肤。";
  } catch {
    Object.assign(preference, fallback);
    themeMessage.value = "外观偏好不可用，暂用安全外观。";
  }
  apply();
}
export function initTheme() {
  readTheme();
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) readTheme();
  });
  media.addEventListener("change", apply);
}
export function saveTheme(next: Preference) {
  dirty = true;
  Object.assign(preference, next);
  apply();
  try {
    localStorage.setItem(key, JSON.stringify(preference));
    dirty = false;
    themeMessage.value = "外观已保存到本机。";
  } catch {
    themeMessage.value = "外观保存失败，当前仅预览，请重试。";
  }
}
