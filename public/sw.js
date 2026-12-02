/**
 * Service Worker – macht LifeHub auf dem Smartphone installierbar und
 * vollständig offline lauffähig.
 *
 * Strategie:
 *   - App-Hülle (HTML, JS, CSS, WASM) wird beim ersten Start zwischengespeichert
 *   - danach: erst Cache, dann Netz (schneller Start, funktioniert ohne Verbindung)
 *   - Navigationsanfragen fallen immer auf index.html zurück
 * Die Nutzdaten liegen NICHT hier, sondern in der lokalen SQLite-Datenbank.
 */
const CACHE = 'lifehub-v7'
const CORE = ['./', './index.html', './manifest.webmanifest', './sql-wasm.wasm', './sql-wasm-browser.wasm', './icon-192.png']

/**
 * Beim Installieren wird die App-Hülle vollständig zwischengespeichert.
 * Dazu gehören auch die gebündelten Dateien aus /assets, deren Namen einen
 * Hash enthalten – sie werden deshalb aus der index.html ausgelesen.
 * Ohne diesen Schritt startet die App beim ersten Offline-Aufruf nicht.
 */
async function precache() {
  const cache = await caches.open(CACHE)
  await Promise.all(CORE.map((u) => cache.add(u).catch(() => undefined)))
  try {
    const res = await fetch('./index.html', { cache: 'reload' })
    const html = await res.text()
    await cache.put('./index.html', new Response(html, { headers: { 'Content-Type': 'text/html' } }))
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1])
    await Promise.all(assets.map((u) => cache.add(u).catch(() => undefined)))
    await precacheNachladeteile(cache, assets)
  } catch {
    /* ohne Netz bleibt der vorhandene Cache bestehen */
  }
}

/**
 * Turnen und Einstellungen liegen in eigenen Dateien, die erst beim Öffnen des
 * Bereichs geladen werden. In der index.html stehen sie nicht - sie stecken als
 * "./Name-Hash.js" im Hauptbündel. Ohne diesen Schritt ginge ein Bereich, den
 * man noch nie geöffnet hat, offline nicht auf.
 */
async function precacheNachladeteile(cache, assets) {
  const bundles = assets.filter((u) => u.endsWith('.js'))
  await Promise.all(bundles.map(async (u) => {
    try {
      const basis = new URL(u, self.location.href)
      const res = await cache.match(u)
      if (!res) return
      const text = await res.clone().text()
      const namen = new Set([...text.matchAll(/"\.\/([A-Za-z0-9_.-]+\.js)"/g)].map((m) => m[1]))
      await Promise.all([...namen].map((n) => cache.add(new URL(n, basis).href).catch(() => undefined)))
    } catch {
      /* Nachladeteile sind ein Zusatz - der Start hängt nicht davon ab */
    }
  }))
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('./index.html', copy))
          return res
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))),
    )
    return
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})

/* ------------------------------------------------------------ Mitteilungen */

/**
 * Jede Nachricht MUSS eine sichtbare Mitteilung ergeben - sonst entzieht iOS
 * der App nach kurzer Zeit die Erlaubnis. Deshalb auch bei unlesbarem Inhalt.
 */
self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { /* unlesbar */ }
  event.waitUntil(self.registration.showNotification(d.titel || 'LifeHub', {
    body: d.text || '', tag: d.kennung, icon: './icon-192.png', badge: './icon-192.png',
    data: { ziel: typeof d.ziel === 'string' && d.ziel.startsWith('#/') ? d.ziel : '#/heute' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const ziel = new URL('./index.html' + event.notification.data.ziel, self.registration.scope).href
  event.waitUntil((async () => {
    const fenster = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const offen = fenster.find((f) => f.url.startsWith(self.registration.scope))
    if (!offen) return self.clients.openWindow(ziel)
    await offen.focus()
    offen.postMessage({ art: 'oeffne', ziel: event.notification.data.ziel })
  })())
})
