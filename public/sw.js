/*
 * Lets the app open without a connection, showing what was looked at before.
 *
 * Built files carry a hash in their name and the data carries a stamp, so a saved
 * copy of either is never out of date. The page itself is always asked for first.
 */
const KEEP = "atlas-1", MOST = 400;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== KEEP) await caches.delete(k);
  await self.clients.claim();
})()));

async function save(req, res) {
  const c = await caches.open(KEEP);
  await c.put(req, res);
  if (Math.random() < 0.05) {
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MOST))) await c.delete(k);
  }
}

self.addEventListener("fetch", (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || request.headers.has("range")) return;
  const page = request.mode === "navigate";
  // borders, people and built files name their own version; pictures may change under the same name
  const fixed = /\/assets\//.test(url.pathname) || url.searchParams.has("v");
  e.respondWith((async () => {
    const key = page ? new URL("./", location).href : request;
    if (fixed) { const old = await caches.match(request); if (old) return old; }
    try {
      const res = await fetch(request);
      if (res.status === 200) e.waitUntil(save(key, res.clone()).catch(() => {}));
      return res;
    } catch (err) {
      const old = await caches.match(key);
      if (old) return old;
      throw err;
    }
  })());
});
