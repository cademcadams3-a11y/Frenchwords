// A retired test copy (voice-test/) used to live at this path. This service worker replaces
// its old one on the next visit: it deletes what that copy stored (including a 77 MB model), unregisters itself and sends
// any open page to the main app.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const scope = self.registration.scope;
      // Remove only what was stored for this folder (the main app shares some cache names).
      for (const k of await caches.keys()) {
        const c = await caches.open(k);
        const reqs = await c.keys();
        for (const r of reqs) if (r.url.startsWith(scope)) await c.delete(r);
        if (!(await c.keys()).length) await caches.delete(k);
      }
      await self.registration.unregister();
      for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(new URL('../', scope).href);
    })(),
  );
});
