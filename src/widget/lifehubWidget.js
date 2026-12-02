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
  grund: Color.dynamic(new Color('#ffffff'), new Color('#1a1a19')),
  feld: Color.dynamic(new Color('#f2f4f8'), new Color('#2a2a28')),
  text: Color.dynamic(new Color('#0b0b0b'), new Color('#ffffff')),
  leise: Color.dynamic(new Color('#6b6964'), new Color('#a3a29b')),
  blau: Color.dynamic(new Color('#2a78d6'), new Color('#5b9ff0')),
  blauFeld: Color.dynamic(new Color('#e4effb'), new Color('#1d3350')),
  rot: new Color('#d03b3b'),
  gruen: Color.dynamic(new Color('#0a8a0a'), new Color('#3ccf5a')),
  gruenFeld: Color.dynamic(new Color('#e2f5e2'), new Color('#17381d')),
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

function baue(d, groesse) {
  const w = new ListWidget()
  w.backgroundColor = F.grund
  // Nicht die Web-Adresse: Die öffnet den Browser, und dort ist LifeHub nicht
  // angemeldet. Ein Tipp neben die To-dos zeigt die Liste in Scriptable.
  w.url = URLScheme.forRunningScript()
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)
  w.setPadding(15, 15, 13, 15)
  if (d.fehler) {
    text(w, 'LifeHub', 17, F.text, true)
    w.addSpacer(6)
    const x = text(w, fehlerText(d.fehler), 13, F.leise)
    x.lineLimit = 4
    return w
  }
  const jetzt = new Date().toTimeString().slice(0, 5)
  const klein = groesse === 'small'
  const gross = groesse === 'large' || groesse === 'extraLarge'
  const [tagName, datum] = d.titel.split(', ')

  /* Kopf: Wochentag groß, darunter Datum und Schicht, rechts die Zahl. */
  const kopf = w.addStack()
  kopf.centerAlignContent()
  const links = kopf.addStack()
  links.layoutVertically()
  text(links, klein ? tagName.slice(0, 2) : tagName, gross ? 22 : 16, F.text, true)
  text(links, d.alt ? `ohne Netz, ${d.uhr}` : [datum, klein ? null : d.tagesart].filter(Boolean).join('  ·  '), gross ? 13 : 11, F.leise)
  kopf.addSpacer()
  const marke = kopf.addStack()
  marke.setPadding(4, 10, 4, 10)
  marke.cornerRadius = 11
  marke.backgroundColor = d.offen ? F.blauFeld : F.gruenFeld
  text(marke, d.offen ? (klein ? d.offen : `${d.offen} offen`) : klein ? '✓' : '0 offen', gross ? 14 : 12, d.offen ? F.blau : F.gruen, true)
  w.addSpacer(gross ? 11 : 7)

  /* Platz: im großen Widget sechs Zeilen, sonst drei – so passt es auch aufs kleinste iPhone. */
  let frei = gross ? 6 : 3
  const kommt = d.zeitplan.filter((e) => e.art !== 'aufgabe'
    && (!e.von || (e.bis && e.bis > e.von ? e.bis : e.von) >= jetzt || (e.bis && e.bis <= e.von)))
  const termine = kommt.slice(0, gross ? (d.aufgaben.length > 4 ? 2 : 3) : d.aufgaben.length ? 1 : 3)
  for (const e of termine) {
    const z = w.addStack()
    z.centerAlignContent()
    z.setPadding(gross ? 6 : 3, 10, gross ? 6 : 3, 10)
    z.cornerRadius = 10
    z.backgroundColor = e.art === 'termin' ? F.blauFeld : F.feld
    text(z, e.von || 'ganztags', gross ? 14 : 12, e.art === 'termin' ? F.blau : F.leise, true)
    z.addSpacer(9)
    text(z, e.los ? `${e.titel}  ·  los ${e.los}` : e.titel, gross ? 14 : 12, F.text, e.art === 'termin')
    z.addSpacer()
    w.addSpacer(gross ? 6 : 4)
    frei--
  }

  const passt = d.aufgaben.length <= frei ? d.aufgaben.length : Math.max(1, frei - 1)
  for (const a of d.aufgaben.slice(0, passt)) {
    const z = w.addStack()
    z.centerAlignContent()
    z.setPadding(gross ? 6 : 3, 10, gross ? 6 : 3, 10)
    z.cornerRadius = 10
    z.backgroundColor = F.feld
    symbol(z, 'circle', gross ? 18 : 14, a.dringend ? F.rot : F.blau)
    z.addSpacer(9)
    text(z, beschriftung(a), gross ? 15 : 12, F.text)
    z.addSpacer()
    // Antippen geht nur im mittleren und großen Widget.
    z.url = `${URLScheme.forRunningScript()}?erledigt=${encodeURIComponent(a.id)}`
    w.addSpacer(gross ? 6 : 4)
  }
  if (d.aufgaben.length > passt) text(w, `+ ${d.aufgaben.length - passt} weitere`, 12, F.leise)
  if (!d.aufgaben.length) {
    const z = w.addStack()
    z.centerAlignContent()
    symbol(z, 'checkmark.circle.fill', gross ? 18 : 14, F.gruen)
    z.addSpacer(8)
    text(z, d.gesamt ? 'Alles erledigt' : 'Keine To-dos für heute', gross ? 15 : 12, F.text)
  }

  w.addSpacer()
  const n = d.demnaechst[0]
  if (gross && n) {
    const z = w.addStack()
    z.centerAlignContent()
    symbol(z, 'calendar', 12, F.leise)
    z.addSpacer(6)
    text(z, `${n.text}${n.von ? ` ${n.von}` : ''}  ${n.titel}`, 12, F.leise)
  }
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
