/**
 * Das Widget-Skript mit nachgebauten Scriptable-Befehlen.
 *
 * Geprüft wird die Logik (wer hakt was ab, was wird angelegt, was bleibt
 * unberührt) und dass nur Befehle benutzt werden, die es in Scriptable gibt
 * (@types/scriptable-ios). Wie es auf dem iPhone AUSSIEHT, prüft das nicht.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const SKRIPT = readFileSync(new URL('../src/widget/lifehubWidget.js', import.meta.url), 'utf8')

function iphone(opt: { erinnerungen?: any[]; aufgaben?: any[]; netz?: boolean; tippen?: string; erledigtFehler?: string; ohneZugriff?: boolean; familie?: string } = {}) {
  const server: any[] = (opt.aufgaben ?? []).map((a) => ({ zeit: null, teile: null, dringend: false, ...a }))
  const gerufen: any[] = []
  const dateien = new Map<string, string>()
  const erinnerungen: any[] = []
  const texte: string[] = []
  const adressen: string[] = []
  const seiten: string[] = []
  const LISTE = { title: 'LifeHub' }
  class Reminder {
    title = ''; notes?: string; isCompleted = false; dueDate: any = null; dueDateIncludesTime = true; priority = 0; calendar: any = null
    save() { if (!erinnerungen.includes(this)) erinnerungen.push(this) }
    remove() { erinnerungen.splice(erinnerungen.indexOf(this), 1) }
    static async allCompleted([l]: any[]) { return erinnerungen.filter((r) => r.calendar === l && r.isCompleted) }
    static async allIncomplete([l]: any[]) { return erinnerungen.filter((r) => r.calendar === l && !r.isCompleted) }
  }
  for (const e of opt.erinnerungen ?? []) erinnerungen.push(Object.assign(new Reminder(), { calendar: LISTE }, e))
  class Request {
    headers: any; method = 'GET'; body: any; response: any; timeoutInterval = 0
    constructor(public url: string) {}
    async loadJSON() {
      if (opt.netz === false) throw new Error('offline')
      const pfad = this.url.split('/').pop()
      gerufen.push([this.method, pfad, this.body ? JSON.parse(this.body).id : undefined, this.headers.Authorization])
      this.response = { statusCode: 200 }
      if (pfad === 'erledigt') {
        if (opt.erledigtFehler) { this.response.statusCode = 500; return { fehler: opt.erledigtFehler } }
        const i = server.findIndex((a) => a.id === JSON.parse(this.body).id)
        if (i >= 0) server.splice(i, 1)
        return { erledigt: true }
      }
      return { tag: '2026-12-03', uhr: '09:00', titel: 'Donnerstag, 03.12.', tagesart: 'Frühschicht', offen: server.length, gesamt: server.length,
        zeitplan: [{ art: 'termin', titel: 'Zahnarzt', von: '00:01', bis: '00:00', los: '00:00', ort: null }],
        aufgaben: [...server], morgen: {}, demnaechst: [{ tag: '2026-12-04', text: 'Fr 04.12.', von: '08:00', titel: 'Friseur' }] }
    }
  }
  const stapel = (): any => {
    const s: any = { addStack: stapel, addSpacer() {}, centerAlignContent() {}, layoutVertically() {}, setPadding() {}, addImage: () => ({}),
      addText: (t: string) => { texte.push(t); return {} } }
    return new Proxy(s, { set: (z, k, v) => { if (k === 'url') adressen.push(v); z[k] = v; return true } })
  }
  let gesetzt: any = null
  let fertig = false
  const welt: Record<string, any> = {
    Reminder, Request,
    Calendar: { findOrCreateForReminders: async () => { if (opt.ohneZugriff) throw new Error('kein Zugriff'); return LISTE } },
    FileManager: { local: () => ({ documentsDirectory: () => '/d', joinPath: (a: string, b: string) => `${a}/${b}`,
      writeString: (p: string, t: string) => dateien.set(p, t), readString: (p: string) => dateien.get(p), fileExists: (p: string) => dateien.has(p) }) },
    ListWidget: function () { return stapel() },
    Color: Object.assign(function () {}, { dynamic: () => ({}) }),
    Font: { systemFont: () => ({}), boldSystemFont: () => ({}) },
    Size: function () {}, SFSymbol: { named: () => ({ applyFont() {}, image: {} }) },
    WebView: class { async loadHTML(h: string) { seiten.push(h) } async present() {} },
    Alert: class { addAction() {} async presentAlert() { return 0 } }, 
    URLScheme: { forRunningScript: () => 'scriptable:///run/LifeHub' },
    args: { queryParameters: opt.tippen ? { erledigt: opt.tippen } : {} },
    config: { runsInWidget: !opt.tippen, runsInApp: !!opt.tippen, widgetFamily: opt.familie ?? 'large' },
    Script: { setWidget: (w: any) => { gesetzt = w }, complete: () => { fertig = true } },
  }
  const lauf = async () => {
    const F = Object.getPrototypeOf(async () => {}).constructor
    await new F(...Object.keys(welt), SKRIPT)(...Object.values(welt))
    expect(fertig).toBe(true)
  }
  return { lauf, seiten, erinnerungen, gerufen, texte, adressen, server, dateien, get widget() { return gesetzt } }
}
const marke = (id: string) => ({ notes: `lifehub:${id}`, title: id })

describe('Widget', () => {
  it('zeigt Termine und To-dos; jedes To-do lässt sich antippen', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'Einkaufen', zeit: '17:30' }, { id: 'b', titel: 'Wäsche' }] })
    await i.lauf()
    expect(i.widget).not.toBeNull()
    expect(i.texte).toEqual(expect.arrayContaining(['Donnerstag', '03.12.  ·  Frühschicht', 'Zahnarzt  ·  los 00:00', '2', '17:30 Einkaufen', 'Wäsche']))
    expect(i.adressen).toContain('scriptable:///run/LifeHub?erledigt=a')
  })
  it('führt nie nach Safari – dort ist LifeHub nicht angemeldet', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'A' }] })
    await i.lauf()
    expect(i.adressen.length).toBeGreaterThan(1)
    expect(i.adressen.every((a) => a.startsWith('scriptable:///run/'))).toBe(true)
    expect(SKRIPT).not.toContain('Safari')  // auch nicht aus der Liste heraus
  })
  it('Antippen hakt genau diese Aufgabe ab', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'A' }, { id: 'b', titel: 'B' }], tippen: 'a' })
    await i.lauf()
    expect(i.gerufen.filter((g) => g[1] === 'erledigt').map((g) => g[2])).toEqual(['a'])
    expect(i.server.map((x) => x.id)).toEqual(['b'])
    expect(i.seiten).toHaveLength(1) // danach steht die Liste da
  })
  it('zeigt ohne Netz nur einen Stand von HEUTE, nie einen alten', async () => {
    const i = iphone({ netz: false })
    i.dateien.set('/d/lifehub-heute.json', JSON.stringify({ tag: '2020-01-01', titel: 'Alter Tag', zeitplan: [], aufgaben: [], demnaechst: [] }))
    await i.lauf()
    expect(i.texte).toContain('Gerade keine Verbindung.')
    expect(i.texte).not.toContain('Alter Tag')
  })
  it('funktioniert auch, wenn der Zugriff auf Erinnerungen verweigert wurde', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'Einkaufen' }], ohneZugriff: true })
    await i.lauf()
    expect(i.texte).toContain('Einkaufen')
  })
  it('hat für jede Größe einen Inhalt, auch auf dem Sperrbildschirm', async () => {
    for (const familie of ['small', 'medium', 'large', 'extraLarge', 'accessoryRectangular', 'accessoryCircular', 'accessoryInline']) {
      const i = iphone({ aufgaben: [{ id: 'a', titel: 'Einkaufen' }], familie })
      await i.lauf()
      expect(i.texte.length, familie).toBeGreaterThan(0)
      expect(i.texte.every((x) => typeof x === 'string' && x !== 'undefined'), familie).toBe(true)
    }
  })
})

describe('Liste', () => {
  it('setzt fremden Text nie als HTML ein', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: '</script><img src=x onerror=alert(1)>' }], tippen: 'b' })
    await i.lauf()
    expect(i.seiten[0]).not.toContain('<img')
    expect(i.seiten[0].match(/<\/script>/g)).toHaveLength(1)
  })
  it('das Skript enthält kein rohes Script-Ende, das LifeHub.html zerreißen würde', () => {
    expect(SKRIPT).not.toContain('</script>')
  })
})

describe('Abgleich mit Apples Erinnerungen', () => {
  it('legt fehlende To-dos an und beim zweiten Mal nicht noch einmal', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'Einkaufen', zeit: '17:30' }] })
    await i.lauf(); await i.lauf()
    expect(i.erinnerungen.map((r) => [r.title, r.notes])).toEqual([['17:30 Einkaufen', 'lifehub:a']])
  })
  it('dort Abgehaktes wird in LifeHub abgehakt und verschwindet aus der Liste', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'A' }, { id: 'b', titel: 'B' }], erinnerungen: [{ ...marke('a'), isCompleted: true }] })
    await i.lauf()
    expect(i.gerufen.filter((g) => g[1] === 'erledigt').map((g) => g[2])).toEqual(['a'])
    expect(i.erinnerungen.map((r) => r.title)).toEqual(['B'])
  })
  it('in LifeHub Erledigtes verschwindet aus der Liste', async () => {
    const i = iphone({ aufgaben: [], erinnerungen: [marke('weg')] })
    await i.lauf()
    expect(i.erinnerungen).toEqual([])
    expect(i.gerufen.some((g) => g[1] === 'erledigt')).toBe(false)
  })
  it('fasst selbst eingetragene Erinnerungen nie an', async () => {
    const i = iphone({ erinnerungen: [{ title: 'Privat' }, { title: 'Fertig', isCompleted: true }] })
    await i.lauf()
    expect(i.erinnerungen.map((r) => r.title)).toEqual(['Privat', 'Fertig'])
    expect(i.gerufen.some((g) => g[1] === 'erledigt')).toBe(false)
  })
  it('behält einen Haken, den der Server gerade nicht annimmt', async () => {
    const i = iphone({ aufgaben: [{ id: 'a', titel: 'A' }], erinnerungen: [{ ...marke('a'), isCompleted: true }], erledigtFehler: 'serverfehler' })
    await i.lauf()
    expect(i.erinnerungen).toHaveLength(1)
    expect(i.erinnerungen[0].isCompleted).toBe(true)
  })
})

it('im Skript steht kein echter Zugang', () => {
  expect(SKRIPT).toContain("ZUGANG = '__ZUGANG__'")
})
