"use client";

import { useCallback, useEffect, useState } from "react";

let deferredInstallPrompt = null;
const installListeners = new Set();

function notifyInstallListeners() {
  for (const listener of installListeners) {
    try {
      listener();
    } catch {
      // ignora erro isolado de subscriber
    }
  }
}

function detectStandaloneMode() {
  if (typeof window === "undefined") return false;
  const mediaStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = window.navigator?.standalone === true;
  return Boolean(mediaStandalone || iosStandalone);
}

/**
 * Hook compartilhado para controlar o botão discreto "Instalar App" na sidebar/menu.
 * Aparece apenas quando o navegador emite `beforeinstallprompt` e some automaticamente
 * quando o app já está instalado/rodando em modo standalone.
 */
export function usePwaInstall() {
  const [isStandalone, setIsStandalone] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const syncState = () => {
      const standalone = detectStandaloneMode();
      setIsStandalone(standalone);
      setCanInstall(!standalone && Boolean(deferredInstallPrompt));
    };

    syncState();
    installListeners.add(syncState);

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;

    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener("change", syncState);
    }

    return () => {
      installListeners.delete(syncState);
      if (mediaQuery?.removeEventListener) {
        mediaQuery.removeEventListener("change", syncState);
      }
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredInstallPrompt || installing) return false;
    setInstalling(true);
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      notifyInstallListeners();
      return choice?.outcome === "accepted";
    } catch {
      return false;
    } finally {
      setInstalling(false);
    }
  }, [installing]);

  return {
    canInstall: canInstall && !isStandalone,
    isStandalone,
    installing,
    promptInstall,
  };
}

/**
 * Registra /sw.js de forma segura e captura o evento `beforeinstallprompt`
 * globalmente (montado no RootLayout).
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      notifyInstallListeners();
    };

    const handleAppInstalled = () => {
      deferredInstallPrompt = null;
      notifyInstallListeners();
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    if ("serviceWorker" in navigator) {
      const registerSw = () => {
        navigator.serviceWorker
          .register("/sw.js", { scope: "/", updateViaCache: "none" })
          .catch(() => {
            // Falha silenciosa em ambientes sem suporte ou bloqueio de privacidade
          });
      };

      if (document.readyState === "complete") {
        registerSw();
      } else {
        window.addEventListener("load", registerSw, { once: true });
      }
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  return null;
}
