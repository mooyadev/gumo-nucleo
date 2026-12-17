const CACHE_VERSION = "gumo-nucleo-static-v1";
const OFFLINE_URL = "/offline.html";

const PRECACHE_ASSETS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

function isBypassedPath(pathname) {
  return (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/widget" ||
    pathname.startsWith("/widget/") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/oauth")
  );
}

function isStaticCacheableAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/favicon.svg" ||
    pathname === OFFLINE_URL
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Apenas requisições GET da mesma origem podem passar pelo Service Worker
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // NUNCA faz cache nem intercepta /api/*, /login, /widget (token na URL) ou rotas de autenticação
  if (isBypassedPath(url.pathname)) {
    return;
  }

  // Assets estáticos permitidos: cache-first com atualização segura
  if (isStaticCacheableAsset(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          if (!url.pathname.startsWith("/_next/static/")) {
            event.waitUntil(
              fetch(request)
                .then((fresh) => {
                  if (fresh && fresh.ok && fresh.type === "basic") {
                    return cache.put(request, fresh.clone());
                  }
                  return undefined;
                })
                .catch(() => undefined)
            );
          }
          return cached;
        }

        const networkResponse = await fetch(request);
        if (networkResponse && networkResponse.ok && networkResponse.type === "basic") {
          cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      })
    );
    return;
  }

  // Navegações de página: sempre network-only (nunca cacheia HTML autenticado do D1),
  // exibindo /offline.html somente quando o dispositivo estiver sem sinal.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_VERSION);
        const offlinePage = await cache.match(OFFLINE_URL);
        if (offlinePage) return offlinePage;
        return new Response("Sem conexão no momento. Tente novamente.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
    );
  }
});
