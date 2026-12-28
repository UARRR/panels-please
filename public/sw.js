// Keep the cache local to this installation, including on tools.uarrr.org.
// Bump the revision whenever the offline shell changes.
const scope = self.registration.scope;
const prefix = "panels-please:" + scope + ":";
const version = prefix + "43";
const shell = [
  "./",
  "manifest.webmanifest",
  "mascot.svg",
  "mascot-180.png",
  "mascot-192.png",
  "mascot-512.png",
  "mascot-maskable-512.png",
  "wash.css",
  "headlines.css",
  "editor.css?v=5",
  "mobile.css?v=2",
  "guide.css?v=5",
  "export-status.css",
  "canvas-guide.css",
  "canvas-guide.js",
  "guide.js?v=3",
  "app.js?v=15",
  "install.js?v=2",
  "install.css?v=2",
  "library.js?v=3",
  "sources.js",
  "library.css?v=3",
  "mobile.js?v=2",
  "carousel.js?v=2",
  "client-zip.js",
  "detector.js",
  "editing.js?v=2",
  "export-status.js",
  "geometry.js",
  "layout.js",
  "lanczos.js",
  "navigation.js?v=4",
  "render.js?v=3",
  "share.js?v=2",
  "transition.js?v=2",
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
