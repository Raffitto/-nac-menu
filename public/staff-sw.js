/* NAC Staff shell. Caches the app shell only. Push messages are displayed if a
 * push server ever sends one. This worker does not subscribe by itself. */
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open("nac-staff-shell-1").then((cache) => cache.addAll(["/staff-manifest.json"])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  const text = event.data ? event.data.text() : "NAC Staff";
  event.waitUntil(self.registration.showNotification("NAC Staff", { body: text }));
});
