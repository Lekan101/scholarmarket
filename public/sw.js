const APP_CACHE = "scholarmarket-app-v1";
const ASSET_CACHE = "scholarmarket-assets-v1";
const OFFLINE_LIBRARY_PATH = "/dashboard/offline";
const APP_SHELL = ["/", OFFLINE_LIBRARY_PATH, "/manifest.webmanifest"];
function isStaticAsset(pathname) {
  return pathname.startsWith("/_next/static/")
    || pathname === "/_next/image"
    || pathname.startsWith("/images/")
    || /\.(?:css|js|png|jpg|jpeg|svg|webp|woff2?)$/i.test(pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith("scholarmarket-") && ![APP_CACHE, ASSET_CACHE].includes(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && url.pathname === OFFLINE_LIBRARY_PATH) {
          try {
            const cache = await caches.open(APP_CACHE);
            await cache.put(request, response.clone());
          } catch (error) {
            console.error("Unable to cache the offline library page:", error);
          }
        }
        return response;
      } catch {
        const cachedPage = url.pathname === OFFLINE_LIBRARY_PATH
          ? await caches.match(request)
          : null;
        const cachedShell = cachedPage || await caches.match("/");
        return cachedShell || Response.error();
      }
    })());
    return;
  }

  if (!isStaticAsset(url.pathname)) return;

  event.respondWith(
    caches.match(request).then(async (cached) => {
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        try {
          const cache = await caches.open(ASSET_CACHE);
          await cache.put(request, response.clone());
        } catch (error) {
          console.error("Unable to cache a static asset:", error);
        }
      }
      return response;
    })
  );
});
