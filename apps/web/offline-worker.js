/* global self, caches, fetch, URL, Request */
/* eslint-disable no-undef -- build supplies the manifest and revision below */
const assets = __ASSETS__;
const prefix = "learnflow-shell:" + self.registration.scope + ":";
const name = prefix + __REVISION__;
/* eslint-enable no-undef */
self.addEventListener("install", (event) => {
  const files = assets.map(
    (path) =>
      new Request(new URL(path, self.registration.scope), { cache: "reload" }),
  );
  event.waitUntil(caches.open(name).then((cache) => cache.addAll(files)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(prefix) && key !== name)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});
const urls = new Set(
  assets.map((path) => new URL(path, self.registration.scope).href),
);
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const base = new URL(self.registration.scope);
  const entry =
    event.request.mode === "navigate" &&
    url.origin === base.origin &&
    (url.pathname === base.pathname ||
      url.pathname === base.pathname + "index.html" ||
      /^\/(?:projects(?:\/[^/]+)?|goals(?:\/[^/]+)?|focus|records|categories|recurring|calendar|analysis|reviews|route-import)\/?$/.test(
        url.pathname,
      ));
  if (!entry && !urls.has(url.href)) return;
  const key = entry ? new URL("index.html", base).href : url.href;
  event.respondWith(
    caches
      .open(name)
      .then(async (cache) => (await cache.match(key)) ?? fetch(event.request)),
  );
});
