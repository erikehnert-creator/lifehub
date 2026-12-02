// LifeHub – Widget für das iPhone (App „Scriptable“, kostenlos)
//
// Zeigt den Tagesplan und die To-dos. Ein Tipp auf ein To-do hakt es ab.
// Zusätzlich gleicht es die Liste „LifeHub“ in Apples Erinnerungen ab: Dort
// kann man To-dos direkt im Erinnerungen-Widget abhaken.
//
// Kopiert aus LifeHub → Einstellungen → Mitteilungen & Widget. Der Zugang
// unten darf nur den Tagesplan lesen und Aufgaben abhaken; widerrufen lässt
// er sich jederzeit an derselben Stelle.
const ADRESSE = '__ADRESSE__'
const ZUGANG = '__ZUGANG__'
const LISTE = 'LifeHub'

async function ruf(pfad, rumpf) {
  const r = new Request(`${ADRESSE}/${pfad}`)
  r.timeoutInterval = 15
  r.headers = { Authorization: `Bearer ${ZUGANG}`, 'Content-Type': 'application/json' }
  if (rumpf) { r.method = 'POST'; r.body = JSON.stringify(rumpf) }
  const j = await r.loadJSON()
  if (r.response.statusCode !== 200) throw new Error(j.fehler || `Fehler ${r.response.statusCode}`)
  return j
}

// Der letzte Stand bleibt auf dem iPhone, damit das Widget auch ohne Netz etwas zeigt.
const fm = FileManager.local()
const ABLAGE = fm.joinPath(fm.documentsDirectory(), 'lifehub-heute.json')
function merke(d) { fm.writeString(ABLAGE, JSON.stringify(d)) }
function gemerkt() {
  try { return fm.fileExists(ABLAGE) ? JSON.parse(fm.readString(ABLAGE)) : null } catch (e) { return null }
}
async function lade() {
  try {
    const d = await ruf('heute')
    merke(d)
    return d
  } catch (e) {
    const d = gemerkt()
    const heute = new Date()
    const tag = `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, '0')}-${String(heute.getDate()).padStart(2, '0')}`
    // Ein Plan von gestern wäre schlimmer als keiner.
    if (d && d.tag === tag) { d.alt = true; return d }
    return { fehler: String(e.message || e) }
  }
}

/* ------------------------------------------------- Abgleich mit Erinnerungen */

const MARKE = 'lifehub:'
const kennung = (r) => {
  const m = /lifehub:(\S+)/.exec(r.notes || '')
  return m ? m[1] : null
}

// 1. Was in Erinnerungen abgehakt wurde, in LifeHub abhaken.
// 2. Danach die Liste auf den Stand von LifeHub bringen.
// Angefasst werden nur Einträge der Liste „LifeHub“, die LifeHub selbst angelegt hat.
async function gleicheAb() {
  const liste = await Calendar.findOrCreateForReminders(LISTE)
  let fehler = 0
  for (const r of await Reminder.allCompleted([liste])) {
    const id = kennung(r)
    if (!id) continue
    try {
      await ruf('erledigt', { id })
      r.remove()
    } catch (e) {
      // Aufgabe gibt es nicht mehr: aufräumen. Sonst bleibt der Haken für den nächsten Versuch.
      if (/nicht gefunden/.test(String(e.message))) r.remove()
      else fehler++
    }
  }
  // Konnte ein Haken nicht übertragen werden, bleibt die Liste, wie sie ist –
  // sonst stünde die abgehakte Aufgabe sofort wieder offen da.
  if (fehler) throw new Error('Nicht alle Haken konnten übertragen werden.')

  const d = await ruf('heute')
  merke(d)
  const soll = new Map(d.aufgaben.map((a) => [a.id, a]))
  const mittag = new Date(`${d.tag}T12:00:00`)
  for (const r of await Reminder.allIncomplete([liste])) {
    const id = kennung(r)
    if (!id) continue
    const a = soll.get(id)
    if (!a) { r.remove(); continue }
    const titel = beschriftung(a)
    if (r.title !== titel || !r.dueDate || r.dueDate.toDateString() !== mittag.toDateString()) {
      r.title = titel
      r.dueDate = mittag
      r.dueDateIncludesTime = false
      r.save()
    }
    soll.delete(id)
  }
  for (const a of soll.values()) {
    const r = new Reminder()
    r.calendar = liste
    r.title = beschriftung(a)
    r.notes = `${MARKE}${a.id}`
    r.dueDate = mittag
    r.dueDateIncludesTime = false
    r.priority = a.dringend ? 1 : 0
    r.save()
  }
  return d
}
const beschriftung = (a) => `${a.zeit ? `${a.zeit} ` : ''}${a.titel}${a.teile ? ` (${a.teile})` : ''}`

/* ------------------------------------------------------------------- Widget */

const F = {
  grund: Color.dynamic(new Color('#fcfcfb'), new Color('#1a1a19')),
  text: Color.dynamic(new Color('#0b0b0b'), new Color('#ffffff')),
  leise: Color.dynamic(new Color('#6b6964'), new Color('#a3a29b')),
  blau: Color.dynamic(new Color('#2a78d6'), new Color('#3987e5')),
  rot: new Color('#d03b3b'),
  gruen: new Color('#0ca30c'),
}
function text(stapel, t, groesse, farbe, fett) {
  const x = stapel.addText(String(t))
  x.font = fett ? Font.semiboldSystemFont(groesse) : Font.systemFont(groesse)
  x.textColor = farbe
  x.lineLimit = 1
  return x
}

function baue(d, groesse) {
  const w = new ListWidget()
  w.backgroundColor = F.grund
  // Nicht die Web-Adresse: Die öffnet den Browser, und dort ist LifeHub nicht
  // angemeldet. Ein Tipp neben die To-dos zeigt die Liste in Scriptable.
  w.url = URLScheme.forRunningScript()
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)
  w.setPadding(14, 15, 12, 15)
  if (d.fehler) {
    text(w, 'LifeHub', 15, F.text, true)
    w.addSpacer(4)
    const x = text(w, d.fehler === 'Zugang ungueltig' ? 'Zugang widerrufen – Skript neu kopieren.' : 'Keine Verbindung.', 12, F.leise)
    x.lineLimit = 3
    return w
  }
  const jetzt = new Date().toTimeString().slice(0, 5)
  const klein = groesse === 'small'
  const zeilen = groesse === 'large' ? 11 : groesse === 'extraLarge' ? 13 : klein ? 4 : 4

  const kopf = w.addStack()
  kopf.centerAlignContent()
  text(kopf, klein ? d.titel.slice(0, 2) + d.titel.slice(d.titel.indexOf(',')) : d.titel, klein ? 13 : 15, F.text, true)
  if (d.tagesart && !klein) { kopf.addSpacer(6); text(kopf, d.tagesart, 12, F.leise) }
  kopf.addSpacer()
  text(kopf, d.offen === 0 ? '✓' : d.offen, 14, d.offen === 0 ? F.gruen : F.blau, true)
  w.addSpacer(7)

  // Zuerst, was noch kommt und eine Uhrzeit hat; To-dos mit Uhrzeit stehen unten mit Haken.
  const kommt = d.zeitplan.filter((e) => e.art !== 'aufgabe' && (!e.von || (e.bis && e.bis > e.von ? e.bis : e.von) >= jetzt || (e.bis && e.bis <= e.von)))
  const platzTermine = Math.min(kommt.length, groesse === 'large' || groesse === 'extraLarge' ? 5 : 2)
  let frei = zeilen
  for (const e of kommt.slice(0, platzTermine)) {
    const z = w.addStack()
    z.centerAlignContent()
    text(z, e.von || 'ganztags', 13, e.art === 'termin' ? F.blau : F.leise, true)
    z.addSpacer(7)
    text(z, e.los ? `${e.titel} · los ${e.los}` : e.titel, 13, F.text, e.art === 'termin')
    w.addSpacer(4)
    frei--
  }
  if (platzTermine && d.aufgaben.length) { w.addSpacer(2); frei-- }

  const passt = d.aufgaben.length <= frei ? d.aufgaben.length : Math.max(1, frei - 1)
  for (const a of d.aufgaben.slice(0, passt)) {
    const z = w.addStack()
    z.centerAlignContent()
    const s = SFSymbol.named('circle')
    s.applyFont(Font.systemFont(16))
    const b = z.addImage(s.image)
    b.imageSize = new Size(17, 17)
    b.tintColor = a.dringend ? F.rot : F.blau
    z.addSpacer(8)
    text(z, beschriftung(a), klein ? 12 : 14, F.text)
    z.addSpacer()
    // Antippen geht nur im mittleren und großen Widget.
    z.url = `${URLScheme.forRunningScript()}?erledigt=${encodeURIComponent(a.id)}`
    w.addSpacer(klein ? 3 : 5)
  }
  if (d.aufgaben.length > passt) text(w, `+ ${d.aufgaben.length - passt} weitere`, 12, F.leise)
  if (!d.aufgaben.length) text(w, d.gesamt ? 'Alles erledigt.' : 'Keine To-dos heute.', 13, F.leise)

  if (groesse === 'large' || groesse === 'extraLarge') {
    w.addSpacer()
    const n = d.demnaechst[0]
    if (n) text(w, `Nächster Termin: ${n.text}${n.von ? ` ${n.von}` : ''} ${n.titel}`, 12, F.leise)
  } else w.addSpacer()
  if (d.alt) text(w, `ohne Netz · Stand ${d.uhr}`, 10, F.leise)
  return w
}

/* ------------------------------------------------------- Liste in Scriptable */

async function zeigeListe(d) {
  const t = new UITable()
  t.showSeparators = true
  const fuelle = () => {
    t.removeAllRows()
    const k = new UITableRow()
    k.isHeader = true
    k.addText(d.titel || 'LifeHub', d.fehler ? d.fehler : `${d.offen} offen${d.alt ? ` · ohne Netz, Stand ${d.uhr}` : ''}`)
    t.addRow(k)
    for (const a of d.aufgaben || []) {
      const z = new UITableRow()
      z.height = 52
      z.dismissOnSelect = false
      z.addText(`○  ${beschriftung(a)}`)
      z.onSelect = async () => {
        try {
          await ruf('erledigt', { id: a.id })
          d = await ruf('heute')
          merke(d)
        } catch (e) { await hinweis('Nicht abgehakt', String(e.message || e)) }
        fuelle()
        t.reload()
      }
      t.addRow(z)
    }
  }
  fuelle()
  await t.present()
}
async function hinweis(titel, nachricht) {
  const a = new Alert()
  a.title = titel
  a.message = nachricht
  a.addAction('OK')
  await a.presentAlert()
}

/* -------------------------------------------------------------------- Ablauf */

const antippen = args.queryParameters && args.queryParameters.erledigt
if (antippen) {
  let d
  try {
    await ruf('erledigt', { id: antippen })
  } catch (e) { await hinweis('Nicht abgehakt', String(e.message || e)) }
  try { d = await gleicheAb() } catch (e) { d = await lade() }
  Script.setWidget(baue(d, 'large'))
  await zeigeListe(d)
} else {
  // Der Abgleich mit Erinnerungen darf das Widget nie verhindern.
  let d
  try { d = await gleicheAb() } catch (e) { d = await lade() }
  if (config.runsInWidget) Script.setWidget(baue(d, config.widgetFamily || 'large'))
  else if (config.runsInApp) await zeigeListe(d)
}
Script.complete()
