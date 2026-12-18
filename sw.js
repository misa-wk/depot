/*
 * Service Worker der Depot-App – nur für „Teilen“ am Handy (Web Share Target).
 *  Eine geteilte PDF kommt als POST an ./?teilen=1, wird kurz im Cache „geteilt“ abgelegt,
 *  danach öffnet sich die App mit ./?geteilt=1 und liest sie ein.
 *  Sonst greift er nicht ein: kein Zwischenspeichern der App, alles kommt wie bisher frisch vom Server.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || !url.searchParams.has('teilen')) return;
  e.respondWith((async () => {
    const daten = await e.request.formData();
    const dateien = daten.getAll('pdf').filter(f => f && typeof f !== 'string');
    await caches.delete('geteilt');
    const c = await caches.open('geteilt');
    let i = 0;
    for (const f of dateien) await c.put(new Request(`./geteilt/${i++}/${encodeURIComponent(f.name || 'beleg.pdf')}`), new Response(f, { headers: { 'Content-Type': f.type || 'application/pdf' } }));
    return Response.redirect(new URL('./?geteilt=1', self.registration.scope).href, 303);
  })());
});
