// Minimal service worker: makes the app installable without caching anything.
// The app manages its own data; every fetch falls through to the network.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Intentionally no respondWith: the browser handles the request normally.
});
