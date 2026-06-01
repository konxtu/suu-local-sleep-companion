const SHELL_CACHE = "suu-shell-v3";
const RUNTIME_CACHE = "suu-runtime-v1";
const SHELL_URLS = ["/", "/manifest.webmanifest", "/icon.svg"];
const LOCAL_API_PREFIXES = ["/local-llm", "/local-tts"];
const VITE_ASSET_PREFIX = "/assets/";

function isLocalRuntimeRequest(url) {
  return LOCAL_API_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

function isCacheableResponse(response) {
  return response && response.ok && response.type !== "opaque";
}

function assetUrlsFromHtml(html) {
  const urls = new Set();
  const assetPattern = /["'](\/assets\/[^"']+\.(?:css|js))["']/g;
  let match = assetPattern.exec(html);

  while (match) {
    urls.add(match[1]);
    match = assetPattern.exec(html);
  }

  return [...urls];
}

async function cacheRequest(cache, request) {
  const response = await fetch(request);
  if (isCacheableResponse(response)) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function precacheShell() {
  const shellCache = await caches.open(SHELL_CACHE);
  const runtimeCache = await caches.open(RUNTIME_CACHE);

  await Promise.all(
    SHELL_URLS.map(async (url) => {
      try {
        const request = new Request(url, { cache: "reload" });
        const response = await cacheRequest(shellCache, request);

        if (url === "/" && isCacheableResponse(response)) {
          const html = await response.clone().text();
          await Promise.all(
            assetUrlsFromHtml(html).map((assetUrl) =>
              cacheRequest(runtimeCache, new Request(assetUrl, { cache: "reload" })).catch(
                () => undefined,
              ),
            ),
          );
        }
      } catch {
        // Best-effort install: a stale shell is better than a failed worker update.
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.registration.navigationPreload?.enable?.(),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith("suu-shell-") && key !== SHELL_CACHE)
              .map((key) => caches.delete(key)),
          ),
        ),
    ]),
  );
  self.clients.claim();
});

async function respondToNavigation(event) {
  const shellCache = await caches.open(SHELL_CACHE);

  try {
    const preload = await event.preloadResponse;
    const response = preload || (await fetch(event.request));
    if (isCacheableResponse(response)) {
      await shellCache.put("/", response.clone());
    }
    return response;
  } catch {
    return (
      (await shellCache.match("/")) ||
      new Response("suu is offline and the app shell is not cached yet.", {
        status: 503,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
      })
    );
  }
}

async function respondToAsset(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheableResponse(response)) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function respondNetworkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);

  try {
    const response = await fetch(request);
    if (isCacheableResponse(response)) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const requestUrl = new URL(event.request.url);
  if (
    requestUrl.origin !== self.location.origin ||
    event.request.method !== "GET" ||
    isLocalRuntimeRequest(requestUrl)
  ) {
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(respondToNavigation(event));
    return;
  }

  if (requestUrl.pathname.startsWith(VITE_ASSET_PREFIX)) {
    event.respondWith(respondToAsset(event.request));
    return;
  }

  event.respondWith(respondNetworkFirst(event.request));
});
