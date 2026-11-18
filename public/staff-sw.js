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
  let payload = { title: "NAC Staff", body: "NAC Staff", url: "/?demo=1&restaurant-db=1&staff=1" };
  try {
    payload = { ...payload, ...(event.data ? event.data.json() : {}) };
  } catch {
    payload.body = event.data ? event.data.text() : payload.body;
  }
  event.waitUntil(self.registration.showNotification(payload.title, { body: payload.body, data: { url: payload.url } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || "/?demo=1&restaurant-db=1&staff=1";
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((windows) => {
    const open = windows.find((window) => window.url.includes("staff=1"));
    if (open) return open.focus();
    return self.clients.openWindow(target);
  }));
});
