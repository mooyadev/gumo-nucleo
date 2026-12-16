export const THEME_COOKIE_NAME = "gumo_theme";
export const DEFAULT_THEME = "dark";

export function normalizeTheme(value) {
  return value === "light" ? "light" : "dark";
}
