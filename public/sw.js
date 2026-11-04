// Offline play for the home-screen app. Registered only in production builds served over HTTPS (or localhost).
// Only classic Astro Party works offline; 3D and the phone controller (/pad) need the Mac's game server, so their pages always come from the network.
// v2: v1 could store the 3D page in place of the classic one.
const CACHE = "astro-party-v2";
// The folder the game is served from: "/" on the Mac, "/astro-party-2/" on GitHub Pages.
const BASE = new URL(self.registration.scope).pathname;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([BASE, `${BASE}icons/icon-192.png`, `${BASE}icons/icon-512.png`])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  // Old copies of this app's cache only (anything else on this site is left alone).
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("astro-party-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

// Keep a copy of a good response; the worker stays alive until it's stored.
const remember = (event, key, response) => {
  if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(key, copy))); }
  return response;
};
const offline3d = () => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>3D Astro Party</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#080b1c;color:#d9dcff;font:600 18px system-ui;text-align:center;padding:16px">
<div><h1 style="font-size:28px">3D ASTRO PARTY NEEDS THE WI-FI</h1><p>(Phone controllers too.) Join the same Wi-Fi as the Mac running <code>npm run party</code>, then reload.</p><p><a href="${BASE}" style="color:#c4f56b">Play classic Astro Party offline</a></p></div>`,
  { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
);

self.addEventListener("fetch", event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Build files are content-hashed and never change: cache first.
  if (url.pathname.startsWith(`${BASE}_next/static/`) || url.pathname.startsWith(`${BASE}icons/`)) {
    event.respondWith(caches.match(request).then(hit => hit ?? fetch(request).then(response => remember(event, request, response))));
  } else if (request.mode === "navigate" && url.pathname === BASE) {
    // The classic page: network first so updates arrive, the cached copy when offline.
    event.respondWith(fetch(request).then(response => remember(event, BASE, response)).catch(() => caches.match(BASE)));
  } else if (request.mode === "navigate") {
    // Any other page (3D, /pad): network only, with a plain explanation when offline. Never stored under BASE.
    event.respondWith(fetch(request).catch(offline3d));
  }
});
