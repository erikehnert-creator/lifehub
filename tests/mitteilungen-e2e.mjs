/**
 * Mitteilungen im echten Browser: Der Service Worker bekommt eine Push-
 * Nachricht zugestellt, zeigt sie an, und ein Tippen führt zum richtigen Tag.
 *
 * Der Weg über Apple selbst lässt sich hier nicht prüfen – nur auf dem iPhone.
 *
 * Aufruf:  npm run build && node tests/mitteilungen-e2e.mjs
 */
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const DIST = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist')
const TYPEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p.endsWith('/')) p += 'index.html'
  const d = path.join(DIST, p)
  if (!d.startsWith(DIST) || !existsSync(d) || !statSync(d).isFile()) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'Content-Type': TYPEN[path.extname(d)] ?? 'application/octet-stream' })
  res.end(readFileSync(d))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const BASIS = `http://127.0.0.1:${server.address().port}/`

let fehler = 0
const pruefe = (name, ok, zusatz = '') => { console.log(`  ${ok ? 'OK  ' : 'FEHL'} ${name} ${zusatz}`); if (!ok) fehler++ }

// Der volle Browser: Die abgespeckte Fassung verbietet Mitteilungen grundsätzlich.
const browser = await chromium.launch({ channel: 'chromium' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['notifications'] })
const page = await ctx.newPage()
const cdp = await ctx.newCDPSession(page)
let registrierung = null
cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { registrierung = e.registrations.find((r) => r.scopeURL === BASIS) ?? registrierung })
await cdp.send('ServiceWorker.enable')
await page.goto(BASIS)
await page.waitForSelector('.tagesplan', { timeout: 60000 })
const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker', { timeout: 30000 })
await page.evaluate(() => navigator.serviceWorker.ready)
for (let i = 0; i < 40 && !registrierung; i++) await page.waitForTimeout(250)

const schick = (data) => cdp.send('ServiceWorker.deliverPushMessage', { origin: BASIS.replace(/\/$/, ''), registrationId: registrierung.registrationId, data })
const gezeigt = () => sw.evaluate(async () => (await self.registration.getNotifications()).map((n) => ({ t: n.title, b: n.body, z: n.data?.ziel })))

await schick(JSON.stringify({ titel: 'Morgen: Zahnarzt', text: 'Donnerstag, 10.12. um 09:30', ziel: '#/plan?tag=2026-12-10', kennung: 'a' }))
await page.waitForTimeout(800)
let n = await gezeigt()
pruefe('Die Mitteilung wird angezeigt', n.some((x) => x.t === 'Morgen: Zahnarzt' && x.b.includes('09:30')), JSON.stringify(n))

await schick(JSON.stringify({ titel: 'Morgen: Zahnarzt', text: 'noch einmal', kennung: 'a' }))
await page.waitForTimeout(600)
pruefe('Dieselbe Mitteilung steht nicht doppelt da', (await gezeigt()).length === 1)

await schick('kein json')
await page.waitForTimeout(600)
pruefe('Auch eine unlesbare Nachricht ergibt eine sichtbare Mitteilung', (await gezeigt()).some((x) => x.t === 'LifeHub'))

await schick(JSON.stringify({ titel: 'Böse', ziel: 'https://boese.de/', kennung: 'b' }))
await page.waitForTimeout(600)
pruefe('Eine fremde Adresse wird nicht übernommen', (await gezeigt()).find((x) => x.t === 'Böse')?.z === '#/heute')

await page.evaluate(() => navigator.serviceWorker.controller !== null)
await sw.evaluate(async () => { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage({ art: 'oeffne', ziel: '#/plan?tag=2026-12-10' }) })
await page.waitForTimeout(1200)
pruefe('Antippen führt zum richtigen Tag', (await page.locator('.tag-leiste-titel').innerText().catch(() => '')).includes('10.12.2026'))

await page.goto(BASIS + '#/einstellungen/mitteilungen')
await page.waitForTimeout(1500)
pruefe('Die Einstellungen bieten das Einschalten an', await page.locator('button', { hasText: 'Mitteilungen einschalten' }).count() === 1)
await page.locator('button', { hasText: 'Mitteilungen einschalten' }).click().catch(() => {})
await page.waitForTimeout(1200)
pruefe('Ohne Anmeldung steht da, was zu tun ist', (await page.locator('[role=alert]').innerText().catch(() => '')).includes('Konto & Synchronisation'))

await browser.close(); server.close()
console.log(`\n=== ${fehler === 0 ? 'alles bestanden' : fehler + ' fehlgeschlagen'} ===`)
process.exit(fehler ? 1 : 0)
