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

// In der klaren und der getönten Darstellung macht iOS JEDE Farbe weiß und
// behält nur ihre Deckkraft. Deshalb trägt hier nie eine Fläche oder eine
// Farbe die Bedeutung: Felder sind fast durchsichtig, Rangfolge entsteht über
// Deckkraft und Schriftgröße, Dringendes hat ein eigenes Symbol.
const F = {
  grund: Color.dynamic(new Color('#ffffff'), new Color('#1a1a19')),
  feld: Color.dynamic(new Color('#000000', 0.06), new Color('#ffffff', 0.12)),
  text: Color.dynamic(new Color('#0b0b0b'), new Color('#ffffff')),
  leise: Color.dynamic(new Color('#0b0b0b', 0.6), new Color('#ffffff', 0.66)),
  blau: Color.dynamic(new Color('#2a78d6'), new Color('#7db4f5')),
  rot: Color.dynamic(new Color('#d03b3b'), new Color('#ff7b7b')),
  gruen: Color.dynamic(new Color('#0a8a0a'), new Color('#5fdc77')),
}
function text(stapel, t, groesse, farbe, fett) {
  const x = stapel.addText(String(t))
  x.font = fett ? Font.boldSystemFont(groesse) : Font.systemFont(groesse)
  x.textColor = farbe
  x.lineLimit = 1
  return x
}
function symbol(stapel, name, groesse, farbe) {
  const s = SFSymbol.named(name)
  s.applyFont(Font.systemFont(groesse))
  const b = stapel.addImage(s.image)
  b.imageSize = new Size(groesse + 2, groesse + 2)
  b.tintColor = farbe
}
const abhakAdresse = (a) => `${URLScheme.forRunningScript()}?erledigt=${encodeURIComponent(a.id)}`
const kreis = (a) => (a.dringend ? 'exclamationmark.circle' : 'circle')

/** Was heute noch kommt; To-dos mit Uhrzeit stehen bei den To-dos. */
function kommendes(d) {
  const jetzt = new Date().toTimeString().slice(0, 5)
  return d.zeitplan.filter((e) => e.art !== 'aufgabe'
    && (!e.von || (e.bis && e.bis > e.von ? e.bis : e.von) >= jetzt || (e.bis && e.bis <= e.von)))
}

/** Eine Zeile mit Uhrzeit. */
function terminZeile(ziel, e, g, feld) {
  const z = ziel.addStack()
  z.centerAlignContent()
  if (feld) { z.setPadding(6, 10, 6, 10); z.cornerRadius = 10; z.backgroundColor = F.feld }
  text(z, e.von || 'ganztags', g, e.art === 'termin' ? F.blau : F.leise, true)
  z.addSpacer(8)
  text(z, e.los ? `${e.titel}  ·  los ${e.los}` : e.titel, g, F.text, e.art === 'termin')
  z.addSpacer()
}

/** Ein To-do zum Antippen. */
function todoZeile(ziel, a, g, feld) {
  const z = ziel.addStack()
  z.centerAlignContent()
  if (feld) { z.setPadding(6, 10, 6, 10); z.cornerRadius = 10; z.backgroundColor = F.feld }
  symbol(z, kreis(a), g + 3, a.dringend ? F.rot : F.blau)
  z.addSpacer(9)
  text(z, beschriftung(a), g, F.text)
  z.addSpacer()
  // Antippen einzelner Zeilen geht nur im mittleren und großen Widget.
  z.url = abhakAdresse(a)
}

function nichtsZuTun(ziel, d, g) {
  const z = ziel.addStack()
  z.centerAlignContent()
  symbol(z, 'checkmark.circle', g + 3, F.gruen)
  z.addSpacer(8)
  text(z, d.gesamt ? 'Alles erledigt' : 'Keine To-dos heute', g, F.text)
}

function naechsterTermin(ziel, d, g) {
  const n = d.demnaechst[0]
  if (!n) return
  const z = ziel.addStack()
  z.centerAlignContent()
  symbol(z, 'calendar', g, F.leise)
  z.addSpacer(6)
  text(z, `${n.text}${n.von ? ` ${n.von}` : ''}  ${n.titel}`, g, F.leise)
}

/** Termine zuerst, dann To-dos, höchstens `platz` Zeilen. */
function zeilen(ziel, d, platz, terminPlatz, g, feld, abstand) {
  const termine = kommendes(d).slice(0, d.aufgaben.length ? terminPlatz : platz - 1)
  for (const e of termine) { terminZeile(ziel, e, g, feld); ziel.addSpacer(abstand) }
  const frei = platz - termine.length
  const passt = d.aufgaben.length <= frei ? d.aufgaben.length : Math.max(1, frei - 1)
  for (const a of d.aufgaben.slice(0, passt)) { todoZeile(ziel, a, g, feld); ziel.addSpacer(abstand) }
  if (d.aufgaben.length > passt) text(ziel, `+ ${d.aufgaben.length - passt} weitere`, g - 2, F.leise)
  if (!d.aufgaben.length) nichtsZuTun(ziel, d, g)
  return termine.length + Math.max(passt, 1) + (d.aufgaben.length > passt ? 1 : 0)
}

function baue(d, groesse) {
  const w = new ListWidget()
  // Nicht die Web-Adresse: Die öffnet den Browser, und dort ist LifeHub nicht
  // angemeldet. Ein Tipp neben die To-dos zeigt die Liste in Scriptable.
  w.url = URLScheme.forRunningScript()
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)
  const sperre = String(groesse).startsWith('accessory')
  if (!sperre) { w.backgroundColor = F.grund; w.setPadding(15, 16, 13, 16) }
  if (d.fehler) {
    text(w, 'LifeHub', sperre ? 13 : 17, F.text, true)
    const x = text(w, sperre ? 'bitte öffnen' : fehlerText(d.fehler), sperre ? 12 : 13, F.leise)
    x.lineLimit = sperre ? 1 : 4
    return w
  }
  if (sperre) return baueSperre(w, d, groesse)

  const [tagName, datum] = d.titel.split(', ')
  const unter = d.alt ? `ohne Netz, ${d.uhr}` : datum

  if (groesse === 'medium') {
    const quer = w.addStack()
    const links = quer.addStack()
    links.layoutVertically()
    links.size = new Size(88, 0)
    text(links, tagName, 16, F.text, true).minimumScaleFactor = 0.7
    text(links, unter, 12, F.leise).minimumScaleFactor = 0.7
    if (d.tagesart) text(links, d.tagesart, 12, F.leise).minimumScaleFactor = 0.7
    links.addSpacer()
    text(links, d.offen, 36, d.offen ? F.text : F.gruen, true)
    text(links, 'offen', 12, F.leise)
    quer.addSpacer(14)
    const rechts = quer.addStack()
    rechts.layoutVertically()
    const n = zeilen(rechts, d, 4, 2, 15, false, 9)
    rechts.addSpacer()
    if (n <= 3) naechsterTermin(rechts, d, 12)
    return w
  }

  const gross = groesse !== 'small'
  const kopf = w.addStack()
  kopf.centerAlignContent()
  const links = kopf.addStack()
  links.layoutVertically()
  text(links, gross ? tagName : tagName.slice(0, 2), gross ? 23 : 17, F.text, true)
  text(links, [unter, gross ? d.tagesart : null].filter(Boolean).join('  ·  '), gross ? 13 : 11, F.leise)
  kopf.addSpacer()
  text(kopf, d.offen, gross ? 34 : 26, d.offen ? F.text : F.gruen, true)
  if (gross) { kopf.addSpacer(5); text(kopf, 'offen', 13, F.leise) }
  w.addSpacer(gross ? 10 : 8)
  zeilen(w, d, gross ? 6 : 3, gross ? 2 : 1, gross ? 15 : 12, gross, gross ? 6 : 5)
  w.addSpacer()
  if (gross) naechsterTermin(w, d, 12)
  return w
}

/** Sperrbildschirm: sehr wenig Platz, keine Farben, keine Flächen. */
function baueSperre(w, d, groesse) {
  const erste = kommendes(d).filter((e) => e.art === 'termin')[0]
  if (groesse === 'accessoryInline') {
    text(w, erste ? `${erste.von || 'heute'} ${erste.titel}` : d.aufgaben[0] ? `${d.offen} offen: ${beschriftung(d.aufgaben[0])}` : 'Nichts offen', 12, F.text)
    return w
  }
  if (groesse === 'accessoryCircular') {
    w.addSpacer()
    const s = w.addStack()
    s.layoutVertically()
    s.centerAlignContent()
    for (const [t, g, fett] of [[d.offen, 22, true], ['offen', 10, false]]) {
      const z = s.addStack()
      z.addSpacer()
      text(z, t, g, F.text, fett)
      z.addSpacer()
    }
    w.addSpacer()
    return w
  }
  // Rechteck: drei Zeilen. Erst der nächste Termin, dann To-dos.
  const zeile = []
  if (erste) zeile.push([`${erste.von || 'heute'}  ${erste.titel}`, null])
  for (const a of d.aufgaben) zeile.push([beschriftung(a), kreis(a)])
  if (!zeile.length) {
    text(w, 'Nichts offen', 15, F.text, true)
    const n = d.demnaechst[0]
    if (n) text(w, `${n.text}  ${n.titel}`, 13, F.leise)
    return w
  }
  const rest = zeile.length - (zeile.length > 3 ? 2 : 3)
  for (const [t, bild] of zeile.slice(0, zeile.length > 3 ? 2 : 3)) {
    const z = w.addStack()
    z.centerAlignContent()
    if (bild) { symbol(z, bild, 13, F.text); z.addSpacer(5) }
    text(z, t, 14, F.text, !bild)
    z.addSpacer()
  }
  if (zeile.length > 3) text(w, `+ ${rest} weitere`, 13, F.leise)
  return w
}

function fehlerText(f) {
  return f === 'Zugang ungueltig'
    ? 'Dieser Zugang gilt nicht (mehr). In LifeHub ein neues Skript erzeugen, 20 Sekunden offen lassen und hier neu einfügen.'
    : 'Gerade keine Verbindung.'
}

/* ------------------------------------------------------- Liste in Scriptable */

// Eine kleine Seite statt einer Tabelle: gut lesbar, große Häkchen. Sie spricht
// selbst mit dem Server. Titel werden nur als Text eingesetzt, nie als HTML.
function seite(d) {
  const sicher = (x) => JSON.stringify(x).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
:root{--g:#f4f5f8;--k:#fff;--t:#0b0b0b;--l:#6b6964;--r:#e6e7eb;--b:#2a78d6;--bf:#e4effb;--gr:#0a8a0a;--rot:#d03b3b}
@media(prefers-color-scheme:dark){:root{--g:#0d0d0d;--k:#1c1c1b;--t:#fff;--l:#a3a29b;--r:#333331;--b:#5b9ff0;--bf:#1d3350;--gr:#3ccf5a}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:var(--g);color:var(--t);font:17px/1.35 -apple-system,system-ui,sans-serif;padding:max(22px,env(safe-area-inset-top)) 16px calc(28px + env(safe-area-inset-bottom))}
h1{font-size:32px;letter-spacing:-.03em;margin:0}
.sub{color:var(--l);margin:2px 0 14px}
.balken{height:8px;border-radius:8px;background:var(--r);overflow:hidden;margin-bottom:20px}
.balken i{display:block;height:100%;background:var(--gr);border-radius:8px;transition:width .3s}
h2{font-size:14px;color:var(--l);font-weight:600;margin:22px 4px 8px}
.karte{background:var(--k);border-radius:16px;overflow:hidden}
.zeile{display:flex;align-items:center;gap:14px;width:100%;min-height:58px;padding:10px 16px;border:0;border-bottom:1px solid var(--r);background:none;color:inherit;font:inherit;text-align:left}
.zeile:last-child{border-bottom:0}
button.zeile:active{background:var(--bf)}
.kreis{flex:0 0 30px;height:30px;border-radius:50%;border:2.5px solid var(--b);display:grid;place-items:center;color:transparent;font-size:18px;font-weight:700;transition:.15s}
.dringend .kreis{border-color:var(--rot)}
.fertig .kreis{background:var(--gr);border-color:var(--gr);color:#fff}
.fertig .titel{text-decoration:line-through;color:var(--l)}
.wartet{opacity:.55}
.titel{flex:1;min-width:0;overflow-wrap:anywhere}
.zeit{font-weight:700;font-variant-numeric:tabular-nums;color:var(--b);min-width:54px}
.klein{display:block;font-size:14px;color:var(--l)}
.leer{padding:26px 18px;text-align:center}
.leer b{display:block;font-size:19px;margin-bottom:4px}
.leer span{color:var(--l)}
#meldung{position:fixed;left:16px;right:16px;bottom:calc(20px + env(safe-area-inset-bottom));background:var(--rot);color:#fff;border-radius:14px;padding:13px 16px;display:none}
</style></head><body>
<h1 id="tag"></h1><div class="sub" id="sub"></div><div class="balken"><i id="balken"></i></div>
<div id="todos"></div><div id="plan"></div><div id="bald"></div><div id="meldung" role="alert"></div>
<script>
var D=${sicher(d)},ADR=${sicher(ADRESSE)},ZUG=${sicher(ZUGANG)},fertig={},wartet={};
function $(i){return document.getElementById(i)}
function el(t,k,x){var e=document.createElement(t);if(k)e.className=k;if(x!=null)e.textContent=x;return e}
function ruf(p,r){return fetch(ADR+'/'+p,{method:r?'POST':'GET',headers:{Authorization:'Bearer '+ZUG,'Content-Type':'application/json'},body:r?JSON.stringify(r):undefined}).then(function(a){return a.json().then(function(j){if(!a.ok)throw new Error(j.fehler||a.status);return j})})}
function melde(t){var m=$('meldung');m.textContent=t;m.style.display='block';clearTimeout(m._t);m._t=setTimeout(function(){m.style.display='none'},5000)}
function block(ziel,titel,kinder){ziel.textContent='';if(!kinder.length)return;if(titel)ziel.appendChild(el('h2','',titel));var k=el('div','karte');kinder.forEach(function(c){k.appendChild(c)});ziel.appendChild(k)}
function todo(a,istFertig){var b=el('button','zeile'+(istFertig?' fertig':'')+(a.dringend?' dringend':'')+(wartet[a.id]?' wartet':''));b.appendChild(el('span','kreis','✓'));var t=el('span','titel',a.titel);if(a.teile)t.appendChild(el('span','klein',a.teile+' Teile'));if(a.zeit)b.appendChild(el('span','zeit',a.zeit));b.appendChild(t);b.setAttribute('aria-label',a.titel+(istFertig?' erledigt':' abhaken'));if(!istFertig)b.onclick=function(){abhaken(a)};return b}
function abhaken(a){if(wartet[a.id])return;wartet[a.id]=1;zeige();ruf('erledigt',{id:a.id}).then(function(r){if(r.erledigt)fertig[a.id]=a;return ruf('heute').then(function(n){D=n},function(){D.aufgaben=D.aufgaben.filter(function(x){return x.id!==a.id||!r.erledigt})})}).catch(function(){melde('Nicht abgehakt. Prüfe die Verbindung und tippe noch einmal.')}).then(function(){delete wartet[a.id];zeige()})}
function zeige(){var teile=(D.titel||'LifeHub').split(', ');$('tag').textContent=teile[0];
if(D.fehler){$('sub').textContent='';var f=el('div','leer');f.appendChild(el('b','','Das hat nicht geklappt'));f.appendChild(el('span','',${sicher(d.fehler ? fehlerText(d.fehler) : '')}));block($('todos'),'',[f]);return}
var offen=D.aufgaben.filter(function(a){return !fertig[a.id]}),ab=Object.keys(fertig).map(function(i){return fertig[i]}),ges=Math.max(D.gesamt,offen.length+ab.length),n=ges-offen.length;
$('sub').textContent=[teile[1],D.tagesart,ges?n+' von '+ges+' erledigt':null,D.alt?'ohne Netz, Stand '+D.uhr:null].filter(Boolean).join('  ·  ');
$('balken').parentNode.style.display=ges?'':'none';$('balken').style.width=(ges?n/ges*100:0)+'%';
var z=offen.map(function(a){return todo(a,false)}).concat(ab.map(function(a){return todo(a,true)}));
if(!z.length){var l=el('div','leer');l.appendChild(el('b','',D.gesamt?'Alles erledigt':'Heute keine To-dos'));l.appendChild(el('span','',D.gesamt?'Für heute ist nichts mehr offen.':'Neue To-dos trägst du in LifeHub auf „Heute“ ein.'));z=[l]}
block($('todos'),'To-dos',z);
block($('plan'),'Zeitplan',D.zeitplan.filter(function(e){return e.art!=='aufgabe'}).map(function(e){var r=el('div','zeile');r.appendChild(el('span','zeit',e.von||'Tag'));var t=el('span','titel',e.titel);var k=[e.bis?'bis '+e.bis:null,e.los?'losfahren um '+e.los:null,e.ort].filter(Boolean).join('  ·  ');if(k)t.appendChild(el('span','klein',k));r.appendChild(t);return r}));
block($('bald'),'Nächste Termine',(D.demnaechst||[]).map(function(e){var r=el('div','zeile');var t=el('span','titel',e.titel);t.appendChild(el('span','klein',e.text+(e.von?'  ·  '+e.von:'')));r.appendChild(t);return r}))}
zeige();
<\/script></body></html>`
}

async function zeigeListe(d) {
  const v = new WebView()
  await v.loadHTML(seite(d))
  await v.present(true)
  // Danach Erinnerungen und Widget auf den neuen Stand bringen.
  try { d = await gleicheAb() } catch (e) { d = await lade() }
  Script.setWidget(baue(d, 'large'))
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
  try {
    await ruf('erledigt', { id: antippen })
  } catch (e) { await hinweis('Nicht abgehakt', 'Prüfe die Verbindung und tippe noch einmal.') }
  await zeigeListe(await lade())
} else if (config.runsInApp) {
  await zeigeListe(await lade())
} else {
  // Der Abgleich mit Erinnerungen darf das Widget nie verhindern.
  let d
  try { d = await gleicheAb() } catch (e) { d = await lade() }
  Script.setWidget(baue(d, config.widgetFamily || 'large'))
}
Script.complete()
