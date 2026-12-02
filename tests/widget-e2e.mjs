/**
 * Die Liste des iPhone-Widgets im echten Browser: anzeigen, abhaken, Fehler.
 *
 * Das Skript läuft mit nachgebauten Scriptable-Befehlen; die Seite, die es
 * erzeugt, wird wirklich geladen und spricht mit einem nachgebauten Server.
 * Das Widget selbst wird nur ANGENÄHERT gezeichnet (Stapel als Kästchen) –
 * wie es auf dem iPhone aussieht, zeigt nur das iPhone.
 *
 * Aufruf:  node --import ./tests/_vorhandener-browser.mjs tests/widget-e2e.mjs
 */
import { chromium } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const WURZEL = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const BILDER = path.join(WURZEL, 'tests', 'ansichten')
mkdirSync(BILDER, { recursive: true })
const ADR = 'https://server.test/planer'
const SKRIPT = readFileSync(path.join(WURZEL, 'src/widget/lifehubWidget.js'), 'utf8')
  .replace('__ADRESSE__', ADR).replace('__ZUGANG__', 'TESTZUGANG')

let fehler = 0
const pruefe = (name, ok, zusatz = '') => { console.log(`  ${ok ? 'OK  ' : 'FEHL'} ${name} ${zusatz}`); if (!ok) fehler++ }

const aufgabe = (id, titel, x = {}) => ({ id, titel, zeit: null, teile: null, dringend: false, ...x })
function tagDaten(aufgaben, gesamt = aufgaben.length) {
  return {
    tag: '2026-12-03', uhr: '09:00', titel: 'Donnerstag, 03.12.', tagesart: 'Spätschicht', offen: aufgaben.length, gesamt,
    zeitplan: [
      { art: 'termin', titel: 'Zahnarzt', von: '09:30', bis: '10:15', los: '09:05', ort: 'Musterstadt' },
      { art: 'schicht', titel: 'Spätschicht', von: '13:30', bis: '22:00', los: null, ort: null },
    ],
    aufgaben, morgen: {}, demnaechst: [{ tag: '2026-12-05', text: 'Sa 05.12.', von: '15:00', titel: 'Geburtstag' }],
  }
}
const VOLL = () => [aufgabe('a', 'Einkaufen', { zeit: '17:30' }), aufgabe('b', 'Wäsche waschen'),
  aufgabe('c', 'Steuer abgeben', { dringend: true }), aufgabe('d', 'Dehnung'), aufgabe('e', 'Teile drucken', { teile: '1/4' })]

/** hell, dunkel – oder klar: iOS macht jede Farbe weiß und behält nur die Deckkraft. */
let MODUS = 'hell'
function farbe(c) {
  if (!c) return 'none'
  const n = parseInt(c.h.slice(1), 16)
  const [r, g, b] = MODUS === 'klar' ? [255, 255, 255] : [n >> 16, (n >> 8) & 255, n & 255]
  return `rgba(${r},${g},${b},${c.a})`
}

/** Scriptable nachgebaut: liefert die erzeugte Seite und eine Zeichnung des Widgets. */
async function laufe(daten, { familie = 'large', imWidget = false } = {}) {
  let html = null, widget = null
  const stapel = (art = 'zeile') => ({
    art, kinder: [], addStack() { const s = stapel(); this.kinder.push(s); return s },
    addText(t) { const x = { text: t }; this.kinder.push(x); return x },
    addImage(b) { const x = { bild: b }; this.kinder.push(x); return x },
    addSpacer(n) { this.kinder.push({ abstand: n ?? null }) },
    layoutVertically() { this.art = 'spalte' }, centerAlignContent() { this.mitte = true },
    setPadding(a, b, c, d) { this.rand = [a, d, c, b] },
  })
  const welt = {
    Request: class { async loadJSON() { this.response = { statusCode: daten.fehler ? 401 : 200 }; return daten } },
    Calendar: { findOrCreateForReminders: async () => { throw new Error('kein Zugriff') } }, Reminder: class {},
    FileManager: { local: () => ({ documentsDirectory: () => '', joinPath: (a, b) => b, writeString() {}, fileExists: () => false }) },
    ListWidget: function () { return stapel('spalte') },
    Color: class { constructor(h, a = 1) { this.h = h; this.a = a } static dynamic(a, b) { return b && MODUS !== 'hell' ? b : a } },
    Font: { systemFont: (g) => ({ g }), boldSystemFont: (g) => ({ g, fett: true }) },
    Size: class { constructor(b, h) { this.b = b; this.h = h } },
    SFSymbol: { named: (n) => ({ applyFont() {}, image: n }) },
    WebView: class { async loadHTML(h) { html = h } async present() {} }, Alert: class { addAction() {} async presentAlert() {} },
    URLScheme: { forRunningScript: () => 'scriptable:///run/LifeHub' }, args: { queryParameters: {} },
    config: { runsInWidget: imWidget, runsInApp: !imWidget, widgetFamily: familie },
    Script: { setWidget: (w) => { widget = w }, complete() {} },
  }
  const F = Object.getPrototypeOf(async () => {}).constructor
  await new F(...Object.keys(welt), SKRIPT)(...Object.values(welt))
  return { html, widget }
}
function zeichne(w, b, h) {
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const z = { calendar: '▦', 'exclamationmark.circle': '◉', circle: '○', 'checkmark.circle': '◎' }
  const teil = (k) => {
    if (k.text !== undefined) return `<span style="font:${k.font.fett ? 700 : 400} ${k.font.g}px system-ui;color:${farbe(k.textColor)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;min-height:${Math.round(k.font.g * 1.22)}px">${esc(k.text)}</span>`
    if (k.bild) return `<span style="color:${farbe(k.tintColor)};font-size:${k.imageSize.h + 3}px;line-height:1;width:${k.imageSize.b}px">${z[k.bild]}</span>`
    if ('abstand' in k) return k.abstand === null ? '<i style="flex:1"></i>' : `<i style="flex:0 0 ${k.abstand}px"></i>`
    return kasten(k)
  }
  const kasten = (s, extra = '') => `<div style="display:flex;flex-direction:${s.art === 'spalte' ? 'column' : 'row'};${s.mitte ? 'align-items:center;' : ''}min-width:0;flex-shrink:0;padding:${(s.rand ?? [0, 0, 0, 0]).join('px ')}px;border-radius:${s.cornerRadius ?? 0}px;background:${farbe(s.backgroundColor)};${s.size ? `width:${s.size.b}px;box-sizing:border-box;` : ''}${extra}">${s.kinder.map(teil).join('')}</div>`
  return kasten(w, `width:${b}px;height:${h}px;border-radius:22px;overflow:hidden;box-sizing:border-box;margin:14px;box-shadow:0 2px 14px #0003`)
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })

/* ------------------------------------------------------------- Liste */
let stand = VOLL(), kaputt = false
const gerufen = []
const page = await ctx.newPage()
const konsole = []
page.on('pageerror', (e) => konsole.push(String(e)))
await page.route(`${ADR}/**`, async (r) => {
  const kopf = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' }
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: kopf })
  if (kaputt) return r.fulfill({ status: 500, headers: kopf, body: '{"fehler":"serverfehler"}' })
  if (r.request().url().endsWith('/erledigt')) {
    const { id } = r.request().postDataJSON()
    gerufen.push([id, r.request().headers().authorization])
    if (id === 'e' && stand.find((x) => x.id === 'e')?.teile === '1/4') {
      stand = stand.map((x) => (x.id === 'e' ? { ...x, teile: '2/4' } : x))
      return r.fulfill({ headers: kopf, body: '{"erledigt":false}' })
    }
    stand = stand.filter((x) => x.id !== id)
    return r.fulfill({ headers: kopf, body: '{"erledigt":true}' })
  }
  return r.fulfill({ headers: kopf, body: JSON.stringify(tagDaten(stand, 5)) })
})
await page.setContent((await laufe(tagDaten(stand, 5))).html)
pruefe('Alle fünf To-dos stehen da', await page.locator('button.zeile').count() === 5)
pruefe('Zeitplan und nächster Termin stehen da', /Zahnarzt[\s\S]*losfahren um 09:05[\s\S]*Geburtstag/.test(await page.locator('body').innerText()))
await page.screenshot({ path: path.join(BILDER, 'widget-liste.png') })
await page.locator('button.zeile', { hasText: 'Wäsche' }).click()
await page.waitForSelector('.fertig')
pruefe('Antippen hakt ab und streicht durch', (await page.locator('.fertig').innerText()).includes('Wäsche'))
pruefe('… und der Server bekommt genau diese Aufgabe mit dem Zugang', JSON.stringify(gerufen) === '[["b","Bearer TESTZUGANG"]]')
pruefe('… der Fortschritt zählt mit', (await page.locator('#sub').innerText()).includes('1 von 5'))
await page.locator('button.zeile', { hasText: 'Teile drucken' }).click()
await page.waitForTimeout(400)
pruefe('Mehrteilige Aufgaben zählen ein Teil hoch und bleiben offen', (await page.locator('body').innerText()).includes('2/4 Teile') && await page.locator('.fertig').count() === 1)
await page.locator('.fertig').click().catch(() => {})
await page.waitForTimeout(200)
pruefe('Erledigtes lässt sich nicht versehentlich noch einmal senden', gerufen.length === 2)
await page.screenshot({ path: path.join(BILDER, 'widget-liste-abgehakt.png') })
kaputt = true
await page.locator('button.zeile', { hasText: 'Dehnung' }).click()
await page.waitForTimeout(500)
pruefe('Ohne Server bleibt das To-do offen und es erscheint eine Meldung',
  await page.locator('.fertig').count() === 1 && await page.locator('#meldung').isVisible())
const kleinste = await page.evaluate(() => Math.min(...[...document.querySelectorAll('button.zeile')].map((b) => b.getBoundingClientRect().height)))
pruefe('Jede Zeile ist groß genug für den Daumen', kleinste >= 44, `(${Math.round(kleinste)} px)`)
pruefe('Kein seitliches Wegrutschen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
pruefe('Keine Fehler', konsole.length === 0, konsole.join(' | '))

await page.setContent((await laufe({ ...tagDaten([], 0), zeitplan: [] })).html)
pruefe('Ein leerer Tag sagt, warum nichts da ist', (await page.locator('body').innerText()).includes('Heute keine To-dos'))
await page.screenshot({ path: path.join(BILDER, 'widget-liste-leer.png') })
await page.setContent((await laufe({ fehler: 'Zugang ungueltig' })).html)
pruefe('Ein ungültiger Zugang sagt, was zu tun ist', (await page.locator('body').innerText()).includes('neues Skript'))

/* ------------------------------------------------------------ Widget */
// Termine ohne Uhrzeit zählen den ganzen Tag – so hängt die Prüfung nicht an der Uhr.
const VOLLER_TAG = { ...tagDaten([...VOLL(), ...VOLL().map((a) => ({ ...a, id: a.id + '2', titel: 'Eine Aufgabe mit einem sehr langen Namen, der nicht passt' }))], 12),
  zeitplan: ['Geburtstag', 'Feiertag', 'Urlaub', 'Messe'].map((titel) => ({ art: 'termin', titel, von: null, bis: null, los: null, ort: null })) }
const EINS = { ...tagDaten([aufgabe('a', 'Festgeld anlegen')], 1), zeitplan: [] }
const LEER = { ...tagDaten([], 0), zeitplan: [] }
// Kleinste (SE) und übliche iPhone-Maße; der Sperrbildschirm hat nur 72 Punkte Höhe.
const GROESSEN = [['large', 338, 354], ['medium', 338, 158], ['small', 158, 158], ['large', 321, 324], ['medium', 321, 148], ['small', 148, 148],
  ['accessoryRectangular', 160, 72], ['accessoryCircular', 72, 72]]
const p2 = await ctx.newPage()
await p2.setViewportSize({ width: 1120, height: 900 })
for (MODUS of ['hell', 'dunkel', 'klar']) {
  let html = ''
  for (const d of [EINS, VOLLER_TAG, LEER]) for (const [fam, b, h] of GROESSEN) {
    const { widget } = await laufe(d, { familie: fam, imWidget: true })
    html += zeichne(fam.startsWith('acc') ? Object.assign(widget, { rand: [0, 0, 0, 0] }) : widget, b, h)
  }
  await p2.setContent(`<body style="margin:0;background:${MODUS === 'hell' ? '#c9d3e0' : '#15171c'};display:flex;flex-wrap:wrap;align-content:flex-start">${html}</body>`)
  if (MODUS === 'klar') await p2.addStyleTag({ content: 'body>div{background:rgba(255,255,255,.06)!important}' })
  const bild = await p2.evaluate(() => {
    const deckkraft = (c) => { const m = c.match(/[\d.]+/g); return !m ? 0 : m.length > 3 ? Number(m[3]) : 1 }
    return {
      ueber: [...document.body.children].map((e) => e.scrollHeight - e.clientHeight).filter((x) => x > 0).length,
      // Ein Feld mit Text darauf: In der klaren Ansicht sind beide weiß. Lesbar
      // bleibt das nur, wenn das Feld fast durchsichtig ist.
      dichtesFeld: Math.max(0, ...[...document.querySelectorAll('body>div div')].filter((e) => e.innerText.trim()).map((e) => deckkraft(getComputedStyle(e).backgroundColor))),
      blasserText: Math.min(...[...document.querySelectorAll('span')].map((e) => deckkraft(getComputedStyle(e).color))),
    }
  })
  pruefe(`${MODUS}: alles passt in jede Größe`, bild.ueber === 0, `(${bild.ueber} zu hoch)`)
  pruefe(`${MODUS}: kein Feld verdeckt seinen Text`, bild.dichtesFeld <= 0.2 && bild.blasserText >= 0.55, JSON.stringify(bild))
  await p2.screenshot({ path: path.join(BILDER, `widget-naeherung-${MODUS}.png`), fullPage: true })
}

await browser.close()
console.log(`\n=== ${fehler === 0 ? 'alles bestanden' : fehler + ' fehlgeschlagen'} ===`)
process.exit(fehler ? 1 : 0)
