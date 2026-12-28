// Keep the cache local to this installation, including on tools.uarrr.org.
// Bump the revision whenever the offline shell changes.
const scope = self.registration.scope;
const prefix = "panels-please:" + scope + ":";
const version = prefix + "22";
const shell = [
  "./",
  "manifest.webmanifest",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "wash.css",
  "headlines.css",
  "editor.css?v=3",
  "mobile.css",
  "guide.css?v=2",
  "export-status.css",
  "canvas-guide.css",
  "canvas-guide.js",
  "guide.js?v=3",
  "app.js?v=8",
  "mobile.js",
  "carousel.js",
  "client-zip.js",
  "detector.js",
  "editing.js",
  "export-status.js",
  "geometry.js",
  "lanczos.js",
  "navigation.js?v=3",
  "render.js?v=3",
  "share.js?v=2",
  "transition.js",
  "worker.js?v=2",
  "example.png",
  "fraunces.woff2",
  "uarrr.jpg",
  "walkthrough.jpg?v=7",
].map((path) => new URL(path, scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) =>
        cache.addAll(shell.map((url) => new Request(url, { cache: "reload" }))),
      ),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// Only the bundled assets are eligible. Never cache imports, exports or
// arbitrary requests from the page. The streaming demo remains online only.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const home =
    request.mode === "navigate" &&
    [scope, scope + "index.html"].includes(url.origin + url.pathname);
  const key = home ? scope : request.url;
  if (!shell.includes(key)) return;
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.status < 500) return response;
      } catch {
        /* Offline. */
      }
      const cache = await caches.open(version);
      return (await cache.match(key)) || Response.error();
    })(),
  );
});
