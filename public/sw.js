// signalbook service worker: makes the app installable and shows a page when offline.
// Data is never cached: signals must always be read from and saved to the server.
const CACHE = "signalbook-v1";
const OFFLINE = "/offline.html";

const install = async () => {
  const cache = await caches.open(CACHE);
  await cache.add(OFFLINE);
  await self.skipWaiting();
};

const activate = async () => {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((k) => k !== CACHE)
      .map(async (k) => {
        await caches.delete(k);
      })
  );
  await self.clients.claim();
};

const navigate = async (request) => {
  try {
    return await fetch(request);
  } catch {
    return (await caches.match(OFFLINE)) ?? Response.error();
  }
};

self.addEventListener("install", (event) => {
  event.waitUntil(install());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") {
    event.respondWith(navigate(event.request));
  }
});
