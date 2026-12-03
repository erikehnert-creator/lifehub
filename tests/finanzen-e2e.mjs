/**
 * Finanzen auf dem Handy (390 × 844): Überblick, Buchen, Klären, Kassensturz.
 *
 * Aufruf:  node tests/finanzen-e2e.mjs   (nach `npm run build:single`)
 * Mit LIFEHUB_BILDER=<Ordner> werden Bildschirmfotos abgelegt.
 */
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const WURZEL = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DATEI = 'file:///' + path.join(WURZEL, 'LifeHub.html').replace(/\\/g, '/')
const BILDER = process.env.LIFEHUB_BILDER

let fehler = 0
function pruefe(name, bedingung, zusatz = '') {
  console.log(`  ${bedingung ? 'OK  ' : 'FEHL'} ${name} ${zusatz}`)
  if (!bedingung) fehler++
}
const pause = (p, ms) => p.waitForTimeout(ms)
async function oeffne(page, hash) {
  await page.goto(DATEI + hash)
  await page.reload()
  await page.waitForSelector('.page', { timeout: 60000 })
  await pause(page, 1000)
}
async function bild(page, name, hoehe = 844) {
  if (!BILDER) return
  await page.setViewportSize({ width: 390, height: hoehe })
  await pause(page, 400)
  await page.screenshot({ path: path.join(BILDER, name + '.png') })
  await page.setViewportSize({ width: 390, height: 844 })
}
const eng = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2)

async function buche(page, betrag, laden, { konto, kategorie, art } = {}) {
  await page.locator('.fab').click()
  await pause(page, 400)
  if (art) await page.locator('.modal .chip', { hasText: art }).first().click()
  await page.locator('.modal .chips').first().waitFor()
  await page.locator('.modal input.input').first().fill(betrag)
  if (laden) await page.locator('.modal input[placeholder="z. B. REWE"]').fill(laden)
  const listen = page.locator('.modal select.select')
  if (konto) await listen.nth(0).selectOption({ index: konto })
  if (kategorie) await listen.nth(1).selectOption({ index: kategorie })
  await page.locator('.modal button', { hasText: /^Speichern$/ }).click()
  await pause(page, 500)
}

async function main() {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const konsole = []
  page.on('console', (m) => { if (m.type() === 'error') konsole.push(m.text()) })
  page.on('pageerror', (e) => konsole.push(String(e)))

  console.log('\n=== Buchen ===')
  await oeffne(page, '#/finanzen')
  await page.locator('.fab').click()
  await pause(page, 400)
  pruefe('Plus führt in den Finanzen direkt zur Buchung', await page.locator('.modal input[placeholder="z. B. REWE"]').count() === 1)
  pruefe('Notiz und Status sind eingeklappt', await page.locator('.modal textarea').count() === 0)
  await page.keyboard.press('Escape')
  await pause(page, 300)
  await buche(page, '250000', 'Arbeitgeber', { art: 'Einnahme', kategorie: 1 })
  await buche(page, '1250', 'Testmarkt', { kategorie: 2 })
  await buche(page, '1890', 'Testmarkt', { kategorie: 2 })
  await page.locator('.fab').click()
  await pause(page, 400)
  await page.locator('.modal .chip', { hasText: 'Testmarkt' }).first().click()
  const gewaehlt = await page.locator('.modal select.select').nth(1).evaluate((s) => s.selectedIndex)
  pruefe('Bekannter Laden bringt seine Kategorie mit', gewaehlt === 2, `(${gewaehlt})`)
  await bild(page, 'buchen')
  await page.keyboard.press('Escape')
  await pause(page, 300)
  await buche(page, '2217', 'Tankhof')
  await buche(page, '2217', 'Tankstelle', { kategorie: 3 })

  console.log('\n=== Übersicht ===')
  await oeffne(page, '#/finanzen')
  const seite = await page.locator('.page').innerText()
  pruefe('Hinweis auf offene Buchungen', /2 Buchungen sind noch zu klären/.test(seite))
  pruefe('Konten mit Prüfstand', /Konten/.test(seite) && /noch nicht geprüft/.test(seite))
  pruefe('Einnahmen und Ausgaben', /Eingenommen/.test(seite) && /Ausgegeben/.test(seite) && /Übrig bisher/.test(seite))
  pruefe('Kein seitliches Wegrutschen', !(await eng(page)))
  await bild(page, 'uebersicht', 2300)
  await page.locator('.segment button', { hasText: 'Einnahmen' }).click()
  await pause(page, 300)
  pruefe('Einnahmen nach Kategorie', /2\.500,00/.test(await page.locator('.card', { hasText: 'Nach Kategorie' }).innerText()))
  await page.locator('.segment button', { hasText: 'Ausgaben' }).click()
  await page.locator('.card', { hasText: 'Nach Kategorie' }).locator('.list-row').first().click()
  await pause(page, 600)
  pruefe('Kategorie antippen zeigt ihre Buchungen', /buchungen\?art=expense/.test(page.url()))
  const liste = await page.locator('.page').innerText()
  pruefe('… nur diese, mit Monatssumme', !/Arbeitgeber/.test(liste) && /−44,34|−31,40|−22,17/.test(liste))
  await bild(page, 'buchungen')

  console.log('\n=== Klären ===')
  await oeffne(page, '#/finanzen/klaeren')
  await bild(page, 'klaeren')
  pruefe('Kein seitliches Wegrutschen', !(await eng(page)))
  pruefe('Doppelte erkannt', await page.locator('.card', { hasText: 'Sieht doppelt aus (1)' }).count() === 1)
  const offen = page.locator('.card', { hasText: 'Noch offen (1)' })
  pruefe('„Passt“ geht erst mit Kategorie', await offen.locator('button', { hasText: 'Passt' }).isDisabled())
  await offen.locator('.chip').first().click()
  await offen.locator('input[aria-label="Wofür?"]').fill('Tanken')
  await offen.locator('button', { hasText: 'Passt' }).click()
  await pause(page, 400)
  pruefe('Geklärtes verschwindet', await page.locator('.card', { hasText: 'Noch offen' }).count() === 0)
  await page.locator('.klaer-zeile', { hasText: 'Tankhof' }).locator('button', { hasText: 'Löschen' }).click()
  await pause(page, 400)
  pruefe('Danach ist alles geklärt', /Alles geklärt/.test(await page.locator('.page').innerText()))
  await oeffne(page, '#/finanzen/klaeren')
  pruefe('… auch nach dem Neuladen', /Alles geklärt/.test(await page.locator('.page').innerText()))

  console.log('\n=== Kassensturz ===')
  await oeffne(page, '#/finanzen/konten')
  await page.locator('button', { hasText: 'Kassensturz' }).first().click()
  await pause(page, 400)
  const zahl = async () => (await page.locator('.modal .kennzeile-wert').first().innerText()).replace(/\D/g, '')
  const soll = Number(await zahl())
  const feld = page.locator('.modal input.input').first()
  await feld.fill(String(soll + 1890))
  await pause(page, 400)
  pruefe('Nennt die Buchung, die zu viel sein kann', /Testmarkt · 18,90[\s\S]*doppelt oder zu viel/.test(await page.locator('.modal').innerText()))
  await bild(page, 'kassensturz')
  await feld.fill(String(soll))
  await pause(page, 300)
  await page.locator('.modal button', { hasText: /^Stimmt$/ }).click()
  await pause(page, 500)
  pruefe('Geprüft wird vermerkt', /heute geprüft/.test(await page.locator('.page').innerText()))

  console.log('\n=== Einstellungen ===')
  await oeffne(page, '#/einstellungen/mitteilungen')
  const karte = page.locator('.card', { hasText: 'Buchen beim Kauf' })
  await karte.locator('button', { hasText: 'Kurzbefehl' }).click()
  await karte.locator('button', { hasText: 'Zugang anlegen' }).click()
  await pause(page, 500)
  pruefe('Zugang wird einmal gezeigt', (await page.locator('.modal input[aria-label="Zugang"]').inputValue()).length > 30)
  pruefe('Adresse stimmt', /\/functions\/v1\/planer\/buchung$/.test(await page.locator('.modal input[aria-label="Adresse"]').inputValue()))
  await page.locator('.modal button', { hasText: 'Fertig' }).click()
  await pause(page, 300)
  await bild(page, 'buchen-einrichten')
  pruefe('Kein seitliches Wegrutschen', !(await eng(page)))
  await karte.locator('button', { hasText: 'Widerrufen' }).click()
  await page.locator('.modal button', { hasText: 'Widerrufen' }).click()
  await pause(page, 400)
  pruefe('Widerrufen nimmt ihn weg', await karte.locator('button', { hasText: 'Widerrufen' }).count() === 0)

  await page.emulateMedia({ colorScheme: 'dark' })
  await oeffne(page, '#/finanzen')
  await bild(page, 'uebersicht-dunkel', 1200)
  const echte = konsole.filter((t) => !/favicon|manifest|sw\.js|Service ?Worker|net::ERR_FILE_NOT_FOUND/i.test(t))
  pruefe('Keine Fehler in der Konsole', echte.length === 0, echte.slice(0, 2).join(' | '))
  await browser.close()
  console.log(`\n=== ${fehler === 0 ? 'alles bestanden' : fehler + ' Prüfung(en) fehlgeschlagen'} ===\n`)
  process.exit(fehler === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
