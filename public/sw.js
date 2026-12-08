// Sama service worker: exists only so the site can be installed as an app.
//
// It does NOT cache anything and does NOT serve any response. The fetch
// listener below never calls event.respondWith(), so every request (pages,
// payment, auth, /api, /admin, Supabase, PayMongo) goes to the network exactly
// as if no service worker were installed.
//
// Do not add event.respondWith() here without an explicit exclusion list that
// keeps payment, auth, API and admin requests (and every non-GET request) on
// the browser's default network path.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Intentionally empty: see the note at the top of this file.
});
