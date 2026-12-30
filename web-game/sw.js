const CACHE_NAME = "aws-warrior-assets-v20261230-153";
const STATIC_EXT_RE = /\.(?:glb|fbx|png|webp|jpg|jpeg|ico|svg|js|mjs|css|json|woff2|mp3|ogg|wav)$/i;
const CODE_ASSET_RE = /\.(?:js|mjs|css)$/i;
const inFlightCacheFirst = new Map();

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key.startsWith("aws-warrior-assets-") && key !== CACHE_NAME)
          .map(key => caches.delete(key)),
      ),
    ).then(() => self.clients.claim()),
  );
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const key = request.url;
  let pending = inFlightCacheFirst.get(key);
  if (!pending) {
    const pathname = new URL(key).pathname;
    const fetchInit = CODE_ASSET_RE.test(pathname) ? { cache: "reload" } : undefined;
    pending = fetch(request, fetchInit).then(async response => {
      if (response && response.ok && response.status === 200 && response.type === "basic") {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        } catch {
          // Never fail a valid asset response if cache storage rejects concurrent writes.
        }
      }
      return response;
    }).finally(() => {
      inFlightCacheFirst.delete(key);
    });
    inFlightCacheFirst.set(key, pending);
  }
  const response = await pending;
  return response.clone();
}

async function networkFirstWithTimeout(request, timeoutMs = 4000) {
  const cached = await caches.match(request);
  try {
    const networkPromise = fetch(request).then(async response => {
      if (response && response.ok && response.type === "basic") {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    });
    if (!cached) {
      return await networkPromise;
    }
    // Prevent unhandled rejection if networkPromise fails after the timeout wins the race.
    networkPromise.catch(() => {});
    let timer;
    try {
      const response = await Promise.race([
        networkPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
        }),
      ]);
      return response;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    if (cached) return cached;
    throw new Error("Network unavailable and no cached page found.");
  }
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Live grading, admin APIs/UI, credentials, marks APIs, WebSocket upgrades, and sw.js must stay network-direct.
  if (
    url.pathname.startsWith("/Prod/") ||
    url.pathname.startsWith("/Admin/") ||
    url.pathname === "/admin" ||
    url.pathname === "/admin.html" ||
    url.pathname === "/auth-callback.html" ||
    url.pathname === "/src/auth-config.js" ||
    url.pathname === "/ws" ||
    url.pathname.startsWith("/ws/") ||
    url.pathname === "/sw.js"
  ) {
    return;
  }

  if (request.mode === "navigate" || url.pathname === "/src/constant.js" || url.pathname.endsWith(".html") || url.pathname === "/") {
    event.respondWith(networkFirstWithTimeout(request));
    return;
  }

  if (STATIC_EXT_RE.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});
