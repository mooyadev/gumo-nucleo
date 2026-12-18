import { cookies } from "next/headers";
import { PwaRegister } from "@/components/pwa-register";
import {
  THEME_COOKIE_NAME,
  THEME_SCHEME_COOKIE_NAME,
  normalizeThemePref,
  resolveEffectiveTheme,
} from "@/lib/theme";
import "./globals.css";

// Fontes oficiais via Google Fonts (<link>) em vez de next/font/google:
// contorna o erro de build do next/font com JetBrains_Mono (vercel/next.js#99114).
// Jakarta inclui 800 porque títulos e KPIs em app/globals.css usam font-weight: 800.
const GOOGLE_FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap";

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#09090F" },
    { media: "(prefers-color-scheme: light)", color: "#F7F8FC" },
  ],
};

export const metadata = {
  title: {
    default: "Gumô Núcleo · HQ",
    template: "%s · Gumô Núcleo",
  },
  applicationName: "Gumô Núcleo",
  description: "Central operacional interna exclusiva da Gumô Vibe Tech.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Gumô Núcleo",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function RootLayout({ children }) {
  const cookieStore = await cookies();
  const themePref = normalizeThemePref(cookieStore.get(THEME_COOKIE_NAME)?.value);
  // Automático: usa a última leitura do aparelho (cookie) e o cliente corrige ao vivo.
  const theme = resolveEffectiveTheme(themePref, cookieStore.get(THEME_SCHEME_COOKIE_NAME)?.value);

  return (
    <html
      lang="pt-BR"
      data-theme={theme}
      data-theme-pref={themePref}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={GOOGLE_FONTS_HREF} />
      </head>
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
