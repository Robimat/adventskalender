// Service Worker: hält App und Inhalte offline bereit.
const VERSION = "v8";
const SHELL = `advent-shell-${VERSION}`, MEDIA = "advent-media-v1", DATA = "advent-data-v1";
const FILES = ["./", "index.html", "style.css", "crypto.js", "render.js", "app.js", "manifest.webmanifest",
  "fonts/bricolage.woff2", "fonts/figtree.woff2", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("advent-shell-") && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)); }

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const path = url.pathname;
  if (path.includes("/editor")) return; // Editor braucht immer Netz

  // Medien: unveränderlich, also Cache zuerst
  if (path.includes("/data/m/")) {
    e.respondWith(caches.open(MEDIA).then(async c => {
      const hit = await c.match(url.origin + url.pathname);
      if (hit) return hit;
      const r = await fetch(req); if (r.ok) c.put(url.origin + url.pathname, r.clone()); return r;
    }));
    return;
  }
  // Inhalte: die App kümmert sich selbst ums Cachen
  if (path.includes("/data/")) {
    e.respondWith(fetch(req).catch(async () => (await caches.open(DATA).then(c => c.match(url.pathname.replace(/^.*\/data\//, "data/")))) ||
      (await caches.match(url.origin + url.pathname, { ignoreSearch: true })) || Response.error()));
    return;
  }
  // App-Dateien: Netz zuerst (für Updates), bei schlechtem Netz nach 3 s aus dem Cache
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
    try { return await Promise.race([net, timeout(3000)]); }
    catch (err) {
      const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === "navigate" && await c.match("index.html"));
      if (hit) return hit;
      return net;
    }
  })());
});
