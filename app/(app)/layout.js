import { cookies } from "next/headers";
import { getAuthConfig, requireUser } from "@/lib/auth";
import { loadOperationalData } from "@/lib/db";
import {
  THEME_COOKIE_NAME,
  THEME_SCHEME_COOKIE_NAME,
  normalizeThemePref,
  resolveEffectiveTheme,
} from "@/lib/theme";
import { AppShell } from "@/components/app-shell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({ children }) {
  const user = await requireUser();

  const [cookieStore, authConfig, operationalData] = await Promise.all([
    cookies(),
    getAuthConfig(),
    loadOperationalData(),
  ]);

  const initialThemePref = normalizeThemePref(cookieStore.get(THEME_COOKIE_NAME)?.value);
  const initialTheme = resolveEffectiveTheme(
    initialThemePref,
    cookieStore.get(THEME_SCHEME_COOKIE_NAME)?.value
  );

  return (
    <AppShell
      user={user}
      initialTheme={initialTheme}
      initialThemePref={initialThemePref}
      hasGeminiKey={Boolean(authConfig.geminiApiKey)}
      searchProducts={operationalData.products}
      searchInfraCosts={operationalData.infraCosts}
    >
      {children}
    </AppShell>
  );
}
