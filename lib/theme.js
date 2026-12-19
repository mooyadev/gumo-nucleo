export const THEME_COOKIE_NAME = "gumo_theme";
/** Última leitura do aparelho (claro/escuro) para o modo Automático renderizar sem flash. */
export const THEME_SCHEME_COOKIE_NAME = "gumo_scheme";
export const DEFAULT_THEME = "dark";

/** Preferências oferecidas no menu de perfil. */
export const THEME_PREFS = Object.freeze([
  { id: "light", label: "Claro" },
  { id: "dark", label: "Escuro" },
  { id: "system", label: "Automático" },
]);

/** Cor da barra do navegador/PWA (meta theme-color) por tema efetivo. */
export const THEME_COLORS = Object.freeze({ dark: "#09090F", light: "#F7F8FC" });

/** Tema efetivo da interface: sempre "light" ou "dark". */
export function normalizeTheme(value) {
  return value === "light" ? "light" : "dark";
}

/** Preferência salva no cookie: "light", "dark" ou "system" (padrão: escuro nativo H2). */
export function normalizeThemePref(value) {
  return value === "light" || value === "system" ? value : DEFAULT_THEME;
}

/**
 * Tema efetivo a partir da preferência. Em "system", usa a dica do aparelho
 * (cookie gumo_scheme ou matchMedia no cliente); sem dica, escuro.
 */
export function resolveEffectiveTheme(pref, schemeHint) {
  const normalized = normalizeThemePref(pref);
  if (normalized === "system") return normalizeTheme(schemeHint);
  return normalized;
}
