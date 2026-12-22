"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BrandIconGumoIA, BrandLogoNucleo, Symbol04A } from "@/components/brand-marks";
import { GlobalSearchModal } from "@/components/global-search-modal";
import { GumoIADrawer } from "@/components/gumo-ia-drawer";
import { usePwaInstall } from "@/components/pwa-register";
import { NAV_SECTIONS, getRouteMeta } from "@/lib/navigation";
import {
  THEME_COLORS,
  THEME_COOKIE_NAME,
  THEME_PREFS,
  THEME_SCHEME_COOKIE_NAME,
  normalizeTheme,
  normalizeThemePref,
  resolveEffectiveTheme,
} from "@/lib/theme";
import { ChevronIcon, CloseIcon } from "@/components/icons";

const COOKIE_MAX_AGE = 31536000;

function readDeviceScheme() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

/** Aplica o tema efetivo no <html>, grava os cookies e ajusta o meta theme-color. */
function applyThemeToDocument(pref, effective) {
  const root = document.documentElement;
  root.setAttribute("data-theme", effective);
  root.setAttribute("data-theme-pref", pref);
  document.cookie = `${THEME_COOKIE_NAME}=${pref}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
  document.cookie = `${THEME_SCHEME_COOKIE_NAME}=${readDeviceScheme()}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
  let meta = document.querySelector('meta[name="theme-color"][data-gumo-theme="true"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("data-gumo-theme", "true");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", THEME_COLORS[effective] || THEME_COLORS.dark);
}

const MOBILE_BOTTOM_SHORTCUTS = [
  { href: "/", label: "Cockpit", icon: "cockpit" },
  { href: "/clientes", label: "Clientes", icon: "users" },
  { href: "/conteudo", label: "Conteúdo", icon: "file" },
  { href: "/cortex", label: "Pilotos", icon: "cpu" },
];

function NavIcon({ name }) {
  const props = {
    width: 17,
    height: 17,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  switch (name) {
    case "cockpit":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case "key":
      return (
        <svg {...props}>
          <circle cx="7.5" cy="15.5" r="4.5" />
          <path d="m11 12 9.5-9.5" />
          <path d="m18 5 3 3" />
          <path d="m15 8 2.5 2.5" />
        </svg>
      );
    case "users":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "layers":
      return (
        <svg {...props}>
          <path d="m12 2 9 4.5-9 4.5-9-4.5Z" />
          <path d="m3 12 9 4.5 9-4.5" />
          <path d="m3 17.5 9 4.5 9-4.5" />
        </svg>
      );
    case "file":
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6" />
          <path d="M8 13h8" />
          <path d="M8 17h5" />
        </svg>
      );
    case "cpu":
      return (
        <svg {...props}>
          <rect x="5" y="5" width="14" height="14" rx="2" />
          <rect x="9" y="9" width="6" height="6" rx="1" />
          <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
        </svg>
      );
    case "menu":
      return (
        <svg {...props}>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      );
    case "download":
      return (
        <svg {...props}>
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </svg>
      );
    case "server":
    default:
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="6" rx="1.5" />
          <rect x="3" y="14" width="18" height="6" rx="1.5" />
          <circle cx="7" cy="7" r="1" fill="currentColor" />
          <circle cx="7" cy="17" r="1" fill="currentColor" />
        </svg>
      );
  }
}

export function AppShell({
  user,
  initialTheme = "dark",
  initialThemePref = null,
  hasGeminiKey = false,
  searchProducts = [],
  searchInfraCosts = [],
  children,
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [themePref, setThemePref] = useState(normalizeThemePref(initialThemePref ?? initialTheme));
  const [theme, setTheme] = useState(normalizeTheme(initialTheme));
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);
  const profileButtonRef = useRef(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [pendingPath, setPendingPath] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState("⌘K");
  const { canInstall, installing, promptInstall } = usePwaInstall();

  // ⌘K no macOS/iPadOS, Ctrl K nos demais sistemas (o badge fica oculto em toque via CSS)
  useEffect(() => {
    const platform =
      navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "";
    if (!/mac|iphone|ipad|ipod/i.test(platform)) {
      setShortcutLabel("Ctrl K");
    }
  }, []);

  const routeMeta = getRouteMeta(pathname);
  const activePath = pendingPath || pathname;
  const isSecondaryRoute = !MOBILE_BOTTOM_SHORTCUTS.some((item) => item.href === activePath);

  // Limpa estado otimista pendingPath e fecha o drawer mobile ao concluir navegação
  useEffect(() => {
    setPendingPath(null);
    setMobileMenuOpen(false);
  }, [pathname]);

  // Trava rolagem do fundo enquanto o drawer mobile estiver aberto
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  // Atalho global ⌘K / Ctrl+K e ESC para drawer mobile
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (event.key === "Escape" && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const chooseTheme = useCallback((nextPref) => {
    const pref = normalizeThemePref(nextPref);
    const effective = resolveEffectiveTheme(pref, readDeviceScheme());
    setThemePref(pref);
    setTheme(effective);
    applyThemeToDocument(pref, effective);
  }, []);

  // Modo Automático: acompanha a troca claro/escuro do aparelho em tempo real.
  useEffect(() => {
    if (themePref !== "system" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => {
      const effective = media.matches ? "light" : "dark";
      setTheme(effective);
      applyThemeToDocument("system", effective);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [themePref]);

  // Atalho do ⌘K: alterna entre claro e escuro (sai do Automático).
  const toggleTheme = useCallback(() => {
    chooseTheme(theme === "dark" ? "light" : "dark");
  }, [chooseTheme, theme]);

  // Menu de perfil: fecha com clique fora e Esc (devolvendo o foco ao botão).
  useEffect(() => {
    if (!profileOpen) return undefined;
    const onPointerDown = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) setProfileOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileOpen]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Accept: "application/json" },
      });
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  const userInitials = (user?.name || user?.email || "GV")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? "is-open" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      <aside
        className={`sidebar ${mobileMenuOpen ? "is-open" : ""}`}
        aria-label="Navegação principal"
      >
        <div className="sidebar-header">
          <Link
            href="/"
            onClick={() => {
              if (pathname !== "/") setPendingPath("/");
            }}
          >
            <BrandLogoNucleo size={30} />
          </Link>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Fechar menu lateral"
          >
            <CloseIcon />
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV_SECTIONS.map((section) => (
            <div key={section.id}>
              <div className="sidebar-section-title">{section.title}</div>
              <div className="sidebar-links">
                {section.items.map((item) => {
                  const isPending = pendingPath === item.href && pathname !== item.href;
                  const isActive = pendingPath
                    ? pendingPath === item.href
                    : pathname === item.href;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`sidebar-link ${isActive ? "is-active" : ""} ${
                        isPending ? "is-pending" : ""
                      }`}
                      onClick={() => {
                        if (pathname !== item.href) {
                          setPendingPath(item.href);
                        }
                        setMobileMenuOpen(false);
                      }}
                    >
                      <span className="sidebar-link-main">
                        <span className="sidebar-link-icon">
                          <NavIcon name={item.icon} />
                        </span>
                        <span>{item.label}</span>
                      </span>
                      {isPending ? (
                        <span className="sidebar-pending-dot" aria-label="Carregando rota" />
                      ) : item.wave ? (
                        <span className="sidebar-wave-pill">{item.wave}</span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {canInstall && (
            <button
              type="button"
              className="sidebar-install-btn"
              onClick={promptInstall}
              disabled={installing}
              title="Instalar Gumô Núcleo na tela inicial"
            >
              <NavIcon name="download" />
              <span>{installing ? "Instalando..." : "Instalar App"}</span>
            </button>
          )}

          <div className="sidebar-profile" ref={profileRef}>
            {profileOpen && (
              <div className="sidebar-profile-menu" role="menu" aria-label="Perfil e preferências">
                <div className="sidebar-profile-menu-head">
                  <div className="sidebar-user-name">{user?.name || "Fundador"}</div>
                  <div className="sidebar-user-email mono">{user?.email}</div>
                </div>
                <div className="sidebar-profile-section-label" id="sidebar-theme-label">
                  Tema
                </div>
                <div className="sidebar-theme-options" role="group" aria-labelledby="sidebar-theme-label">
                  {THEME_PREFS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={themePref === option.id}
                      className={`sidebar-theme-option ${themePref === option.id ? "is-active" : ""}`.trim()}
                      onClick={() => chooseTheme(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className="sidebar-profile-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="sidebar-profile-item is-danger"
                  onClick={handleLogout}
                  disabled={loggingOut}
                >
                  {loggingOut ? "Saindo..." : "Sair"}
                </button>
              </div>
            )}
            <button
              type="button"
              ref={profileButtonRef}
              className="sidebar-user-card sidebar-profile-trigger"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen((open) => !open)}
            >
              <span
                className={`sidebar-avatar ${user?.picture ? "has-picture" : ""}`.trim()}
                aria-hidden="true"
                title={userInitials}
              >
                {user?.picture ? (
                  <img src={user.picture} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <Symbol04A size={20} />
                )}
              </span>
              <span className="sidebar-user-meta">
                <span className="sidebar-user-name">{user?.name || "Fundador"}</span>
                <span className="sidebar-user-email mono">{user?.email}</span>
              </span>
              <span className="sidebar-profile-chevron" aria-hidden="true">
                <ChevronIcon up={!profileOpen} />
              </span>
            </button>
          </div>
        </div>
      </aside>

      <div className="main-wrap app-main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Abrir menu de navegação"
              aria-expanded={mobileMenuOpen}
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>

            <div className="topbar-breadcrumb">
              <span className="topbar-section-tag">{routeMeta.sectionTitle}</span>
              <span className="topbar-sep">/</span>
              <span className="topbar-page-title">{routeMeta.label}</span>
            </div>
          </div>

          <div className="topbar-actions topbar-right">
            <button
              type="button"
              className="search-trigger"
              onClick={() => setSearchOpen(true)}
              aria-label="Abrir busca global (Command K)"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span className="search-trigger-label">Buscar...</span>
              <span className="kbd-badge">{shortcutLabel}</span>
            </button>

            <button
              type="button"
              className="ai-trigger-btn"
              onClick={() => setAiOpen(true)}
              aria-label="Abrir drawer contextual Gumô IA"
            >
              <BrandIconGumoIA size={22} />
            </button>
          </div>
        </header>

        <main className="app-content">{children}</main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Atalhos rápidos mobile">
        {MOBILE_BOTTOM_SHORTCUTS.map((item) => {
          const isActive = activePath === item.href && !mobileMenuOpen;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`mobile-bottom-nav-item ${isActive ? "is-active" : ""}`}
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                if (pathname !== item.href) {
                  setPendingPath(item.href);
                }
                setMobileMenuOpen(false);
              }}
            >
              <span className="mobile-bottom-nav-icon">
                <NavIcon name={item.icon} />
              </span>
              <span className="mobile-bottom-nav-label">{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          className={`mobile-bottom-nav-item ${
            mobileMenuOpen || isSecondaryRoute ? "is-active" : ""
          }`}
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-label="Abrir menu completo"
          aria-expanded={mobileMenuOpen}
        >
          <span className="mobile-bottom-nav-icon">
            <NavIcon name="menu" />
          </span>
          <span className="mobile-bottom-nav-label">Menu</span>
        </button>
      </nav>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        products={searchProducts}
        infraCosts={searchInfraCosts}
        onOpenAi={() => setAiOpen(true)}
        onToggleTheme={toggleTheme}
        onNavigateStart={(href) => {
          if (pathname !== href) setPendingPath(href);
        }}
      />

      <GumoIADrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        pathname={pathname}
        hasGeminiKey={hasGeminiKey}
      />
    </div>
  );
}
