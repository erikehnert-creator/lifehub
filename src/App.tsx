/**
 * App-Gerüst: Navigation, Routing (Hash-basiert), Schnelleingabe, Meldungen.
 * Desktop: Seitenleiste. Smartphone: fünf Tabs unten plus Schnelleingabe.
 */
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { StoreProvider, useApp } from './state/store'
import { useAutomatik } from './state/automatik'
import { TodayScreen } from './screens/Today'
import { FinanceScreen } from './screens/Finance'
import { PlannerScreen } from './screens/Planner'
import { TrackingScreen } from './screens/Tracking'
import { GoalsScreen } from './screens/Goals'
import { AnalysisScreen } from './screens/Analysis'
import { SearchScreen } from './screens/Search'
import { ShoppingScreen } from './screens/Shopping'
import { QuickAdd } from './screens/QuickAdd'
import { BereichLaden } from './ui/BereichLaden'
import { Modal } from './ui/components'
import { todayString, formatDay } from './core/dates'
import { tasksForDay } from './core/planner'
import { zeigeZaehler } from './sync/planer'
import { runSync, type SyncZustand } from './sync/engine'
import { getStorageMode, saveNow } from './db/sqlite'
import { writeBackup, folderBackupSupported } from './io/folderBackup'
import { exportFullJson, download, timestampSuffix } from './io/exporters'
import { verifyPin, markUnlocked, isUnlockedInSession, clearUnlocked } from './core/lock'
import { isSignedIn, syncRolle, currentSession } from './sync/auth'
import { useFatSecret } from './state/ernaehrung'
import { automatikTaktMs, type AbgleichAnlass } from './core/fatsecretImport'
import { pendingChangeCount, hasRemoteChanges } from './sync/engine'
import { resolvedSyncUrl, resolvedSyncKey } from './sync/config'
import { Icon, BEREICH_FARBE, type IconName } from './ui/icons'

/**
 * Turnen und Einstellungen werden erst beim Öffnen geladen (siehe BereichLaden).
 * Sie sind die beiden größten Bereiche und gehören nicht zu dem, was beim
 * Start von „Heute" gebraucht wird.
 */
const TurnenScreen = React.lazy(() => import('./screens/Turnen').then((m) => ({ default: m.TurnenScreen })))
const SettingsScreen = React.lazy(() => import('./screens/Settings').then((m) => ({ default: m.SettingsScreen })))

interface Route { area: string; sub: string; params: Record<string, string> }

/** Wie lange der letzte Abgleich her ist – damit sichtbar ist, dass es von selbst läuft. */
function abgeglichenText(zeitpunkt: number | null): string {
  if (!zeitpunkt) return 'noch nicht abgeglichen'
  const min = Math.floor((Date.now() - zeitpunkt) / 60000)
  if (min < 1) return 'gerade abgeglichen'
  if (min === 1) return 'abgeglichen vor 1 Minute'
  if (min < 60) return `abgeglichen vor ${min} Minuten`
  const std = Math.floor(min / 60)
  return std === 1 ? 'abgeglichen vor 1 Stunde' : `abgeglichen vor ${std} Stunden`
}

/**
 * Manche Verlinkungen (etwa vom Finanztag-Punkt zu genau den betroffenen
 * Buchungen) brauchen mehr als Bereich + Unterseite – deshalb trägt die
 * Route auch eine simple Query („?uncategorised=1", „?account=xyz").
 * Bewusst schlicht gehalten: kein URL-Encoding-Schnickschnack, nur was die
 * paar Verlinkungen tatsächlich brauchen.
 */
function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [path, queryString = ''] = raw.split('?')
  const [area = 'heute', sub = ''] = path.split('/')
  const params: Record<string, string> = {}
  if (queryString) {
    for (const pair of queryString.split('&')) {
      if (!pair) continue
      const [k, v = ''] = pair.split('=')
      params[decodeURIComponent(k)] = decodeURIComponent(v)
    }
  }
  return { area: area || 'heute', sub, params }
}

/*
 * Die Seitenleiste zeigt nur Bereiche. Die Reiter eines Bereichs standen früher
 * zusätzlich darunter – direkt neben derselben Reiterleiste auf der Seite.
 */
type NavEintrag = { area: string; route: string; icon: IconName; label: string }

const NAV: NavEintrag[] = [
  { area: 'heute', route: '#/heute', icon: 'heute', label: 'Heute' },
  { area: 'finanzen', route: '#/finanzen', icon: 'finanzen', label: 'Finanzen' },
  { area: 'plan', route: '#/plan', icon: 'plan', label: 'Plan' },
  { area: 'tracking', route: '#/tracking', icon: 'tracking', label: 'Tracking' },
]

const NAV_MORE: NavEintrag[] = [
  { area: 'kalender', route: '#/plan/kalender', icon: 'kalender', label: 'Kalender' },
  { area: 'einkauf', route: '#/einkauf', icon: 'einkauf', label: 'Einkauf' },
  { area: 'turnen', route: '#/turnen', icon: 'training', label: 'Turnen' },
  { area: 'ziele', route: '#/ziele', icon: 'ziele', label: 'Ziele' },
  { area: 'analysen', route: '#/analysen', icon: 'analysen', label: 'Analysen' },
  { area: 'suche', route: '#/suche', icon: 'suche', label: 'Suche' },
  { area: 'einstellungen', route: '#/einstellungen', icon: 'einstellungen', label: 'Einstellungen' },
]

/** Der Kalender ist eine Unterseite von Plan, hat aber einen eigenen Eintrag. */
function aktiverEintrag(route: Route): string {
  if (route.area === 'plan' && route.sub === 'kalender') return 'kalender'
  return route.area
}

function NavSymbol({ n, groesse = 18 }: { n: NavEintrag; groesse?: number }) {
  return (
    <span className="ico" style={{ color: BEREICH_FARBE[n.area] }}>
      <Icon name={n.icon} size={groesse} />
    </span>
  )
}

function Shell() {
  const { ready, error, data, saveState, online, toasts, dismissToast, mutations } = useApp()
  const [route, setRoute] = useState<Route>(parseHash)
  const [quickOpen, setQuickOpen] = useState(false)
  const [quickKind, setQuickKind] = useState<any>(undefined)
  const [moreOpen, setMoreOpen] = useState(false)

  // Fällige Zahlungen buchen und liegengebliebene Aufgaben mitnehmen.
  useAutomatik()

  // Gescrollt wird nicht das Fenster, sondern dieser Bereich – deshalb braucht
  // er einen Griff, an dem „nach ganz oben" anfassen kann.
  const inhalt = useRef<HTMLDivElement>(null)
  const nachObenScrollen = useCallback((sanft: boolean) => {
    inhalt.current?.scrollTo({ top: 0, behavior: sanft ? 'smooth' : 'auto' })
  }, [])

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash()); setMoreOpen(false)
      inhalt.current?.scrollTo({ top: 0, behavior: 'auto' })
    }
    window.addEventListener('hashchange', onHash)
    if (!window.location.hash) window.location.hash = '#/heute'
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = useCallback((r: string) => {
    if (window.location.hash === r) setRoute(parseHash())
    else window.location.hash = r
    setMoreOpen(false)
  }, [])

  const openQuickAdd = useCallback((kind?: any) => { setQuickKind(kind); setQuickOpen(true) }, [])

  // Tastenkürzel: n = neue Erfassung, / = Suche
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el && /input|textarea|select/i.test(el.tagName)) return
      if (e.key === 'n') { e.preventDefault(); openQuickAdd() }
      if (e.key === '/') { e.preventDefault(); navigate('#/suche') }
      if (e.key === 'Escape') setQuickOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, openQuickAdd])

  // Beim Verlassen der App sofort auf die Festplatte schreiben.
  //
  // Sonst greift nur die kurze Verzögerung, mit der Änderungen gesammelt
  // gespeichert werden – wer auf dem Handy etwas einträgt und die App im selben
  // Moment wegwischt, könnte den letzten Eintrag verlieren. Auf dem Handy ist
  // das der Normalfall, dort gibt es kein "Fenster schließen".
  useEffect(() => {
    if (!ready) return
    const sichern = () => { void saveNow() }
    const beiWechsel = () => { if (document.hidden) sichern() }
    window.addEventListener('pagehide', sichern)
    document.addEventListener('visibilitychange', beiWechsel)
    return () => {
      window.removeEventListener('pagehide', sichern)
      document.removeEventListener('visibilitychange', beiWechsel)
    }
  }, [ready])

  // Automatische Ablage in den gewählten Ordner: beim Verlassen und alle 15 Minuten
  useEffect(() => {
    if (!ready || !folderBackupSupported()) return
    const save = () => { void writeBackup(true) }
    const id = setInterval(save, 15 * 60 * 1000)
    const onHide = () => { if (document.hidden) save() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', save)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', save)
    }
  }, [ready])

  // Automatischer Abgleich. Läuft erst, wenn dieses Gerät bei der Erstverbindung
  // eine Rolle bekommen hat – vorher würde ein neues Gerät seinen leeren
  // Anfangsbestand hochladen und alles doppelt erscheinen lassen.
  const [syncEpoche, setSyncEpoche] = useState(0)
  useEffect(() => {
    const bump = () => setSyncEpoche((n) => n + 1)
    window.addEventListener('lifehub:sync-geaendert', bump)
    return () => window.removeEventListener('lifehub:sync-geaendert', bump)
  }, [])

  const [lastSync, setLastSync] = useState<number | null>(null)
  // Ein Abgleich, der im Hintergrund fehlschlägt (falsches Projekt, abgelaufene
  // Anmeldung, fehlendes Schema …), lief bisher komplett lautlos durch: tick()
  // warf das Ergebnis einfach weg. Von außen sah das nicht anders aus als "es
  // gibt gerade nichts zu übertragen" – identisch zu echtem Erfolg. Jetzt wird
  // der Fehler festgehalten und einmalig gemeldet.
  const [syncFehler, setSyncFehler] = useState<string | null>(null)
  const [syncZustand, setSyncZustand] = useState<SyncZustand | null>(null)
  const letzterFehlerRef = useRef<string | null>(null)

  // Von Hand eingetragen geht vor, sonst greift die eingebaute
  // Werkseinstellung (src/sync/config.ts) – so reicht auf einem neuen Gerät
  // die Anmeldung mit E-Mail/Passwort, ohne Projekt-URL und Schlüssel erneut
  // abzutippen.
  const syncUrl = resolvedSyncUrl(data.settings.sync_url)
  const syncKey = resolvedSyncKey(data.settings.sync_key)

  // Ist FatSecret verbunden, holt LifeHub die Ernährung von selbst nach.
  // Einmal beim Start nachfragen – der Zustand liegt auf dem Server, nicht
  // auf dem Gerät, also weiß eine frisch geöffnete App es sonst nicht.
  const fatsecret = useFatSecret()
  const fatsecretVerbunden = !!fatsecret.status?.connected
  const importLaeuft = fatsecretVerbunden && !fatsecret.importStand.fertig
  const automatischRef = useRef(fatsecret.automatisch)
  automatischRef.current = fatsecret.automatisch
  const statusLadenRef = useRef(fatsecret.statusLaden)
  statusLadenRef.current = fatsecret.statusLaden
  // Auch nach einer Anmeldung erneut fragen, nicht nur beim Start: Der
  // FatSecret-Zustand liegt auf dem SERVER. Eine App, die ohne Anmeldung
  // startet, bekaeme sonst nie mit, dass FatSecret verbunden ist - der
  // automatische Abgleich liefe dann erst nach einem Neuladen an.
  useEffect(() => {
    if (ready) void statusLadenRef.current()
  }, [ready, syncEpoche])

  /**
   * FatSecret von selbst nachholen – ohne dass jemand „Abgleichen" drückt.
   *
   * Angestoßen wird von Gelegenheiten, nicht von einer Uhr: App-Start, zurück
   * ins Fenster, wieder online. Jede nennt ihren Anlass, und `automatisch()`
   * entscheidet daran, ob der letzte Abruf lange genug her ist
   * (MINDESTABSTAND_MS). Einen Zeitgeber gibt es nur, solange der Erstimport
   * läuft (automatikTaktMs).
   *
   * Doppelte Anfragen verhindern zwei Riegel: `busy` innerhalb dieses Fensters
   * (Fokus und visibilitychange kommen beim Zurückkehren fast gleichzeitig),
   * und eine Web-Lock-Sperre über Fenster hinweg – am PC sind LifeHub.html und
   * die Webfassung gern gleichzeitig offen.
   *
   * Fehler unterbrechen hier niemanden – wer wissen will, woran es liegt,
   * findet es auf der Ernährungsseite.
   */
  useEffect(() => {
    if (!ready || !fatsecretVerbunden) return

    let cancelled = false
    let busy = false
    const mitSperre = (fn: () => Promise<boolean>): Promise<boolean> => {
      const locks = (navigator as any).locks
      if (!locks?.request) return fn()
      return locks.request('lifehub-fatsecret', { ifAvailable: true },
        (sperre: unknown) => (sperre ? fn() : false))
    }
    // Über eine Ref, nicht über die Abhängigkeiten: `automatisch` hängt am
    // gesamten Datenbild und bekommt bei jeder Änderung eine neue Identität.
    // Stünde es in den Abhängigkeiten, würde der Takt bei jeder Eingabe neu
    // aufgesetzt – und liefe damit praktisch nie bis zu einem Durchlauf.
    // Steht nach einer Runde noch Historie aus, folgt die nächste kurz darauf,
    // statt auf den Minutentakt zu warten. Gemessen: Ein Jahr Historie brauchte
    // zwei Runden – und damit zwei Minuten, von denen fast zwei Minuten reines
    // Warten waren. Die kurze Pause bleibt trotzdem, damit FatSecret nicht in
    // einem Zug mit Anfragen überzogen wird.
    let nachfolger = 0
    const lauf = async (anlass: AbgleichAnlass) => {
      if (cancelled || busy || document.hidden || !navigator.onLine) return
      busy = true
      let weiter = false
      try { weiter = await mitSperre(() => automatischRef.current(anlass)) } finally { busy = false }
      if (weiter && !cancelled) {
        window.clearTimeout(nachfolger)
        nachfolger = window.setTimeout(() => { void lauf('weiter') }, 2000)
      }
    }

    void lauf('start')
    // Morgens in FatSecret eintragen, später LifeHub öffnen: Das deckt der
    // Start ab. Zurück ins Fenster und wieder online die übrigen Fälle.
    const taktMs = automatikTaktMs(importLaeuft)
    const takt = taktMs ? setInterval(() => { void lauf('weiter') }, taktMs) : undefined
    const beiSichtbar = () => { if (!document.hidden) void lauf('vordergrund') }
    const beiOnline = () => { void lauf('online') }
    window.addEventListener('focus', beiSichtbar)
    document.addEventListener('visibilitychange', beiSichtbar)
    window.addEventListener('online', beiOnline)
    return () => {
      cancelled = true
      if (takt) clearInterval(takt)
      window.clearTimeout(nachfolger)
      window.removeEventListener('focus', beiSichtbar)
      document.removeEventListener('visibilitychange', beiSichtbar)
      window.removeEventListener('online', beiOnline)
    }
  }, [ready, fatsecretVerbunden, importLaeuft])

  useEffect(() => {
    if (!ready || !syncUrl || !syncKey) return
    if (!isSignedIn() || !syncRolle()) return

    let cancelled = false
    let busy = false
    let debounce = 0

    const tick = async () => {
      if (cancelled || busy || !navigator.onLine) return
      busy = true
      try {
        const res = await runSync(syncUrl, syncKey)
        if (!cancelled) {
          setSyncZustand(res.zustand)
          if (res.ok) {
            setLastSync(Date.now())
            setSyncFehler(null)
            letzterFehlerRef.current = null
          } else {
            setSyncFehler(res.message)
            // Nur bei einer NEUEN Meldung eine Einblendung – sonst klingelt es
            // alle paar Minuten mit derselben Ursache. Seit die fehlenden
            // Tabellen zu EINEM Satz zusammengefasst sind, bleibt die Meldung
            // dabei auch stabil: Vorher aenderte sie sich mit jeder Tabelle,
            // die gerade zuerst scheiterte, und klingelte deshalb immer neu.
            if (letzterFehlerRef.current !== res.message) {
              letzterFehlerRef.current = res.message
              // Offline und „nicht angemeldet" sind keine Fehler, sondern
              // Zustaende. Dafuer gibt es die Zeile in der Leiste.
              if (res.zustand !== 'offline' && res.zustand !== 'nicht_angemeldet'
                && res.zustand !== 'kein_server') {
                mutations.toast(res.message)
              }
            }
          }
          // Nur nachladen, wenn wirklich etwas hereingekommen ist.
          //
          // Der Takt läuft alle zehn Minuten, bei jedem Fensterwechsel und kurz
          // nach jeder Änderung. In den allermeisten Fällen hat der Abgleich
          // nichts geholt – dann ist ein `reload()` ein vollständiges Einlesen
          // aller rund vierzig Tabellen für nichts. Was das Senden am
          // Datenbestand ändert (`_dirty` zurücksetzen), steht in keiner
          // Anzeige; der Stand der Übertragung wird ohnehin getrennt gezählt.
          if (res.pulled > 0 || res.conflicts > 0) mutations.reload()
        }
      } finally {
        busy = false
      }
    }

    // Kurz nach einer Änderung: nicht sofort, damit mehrere Eingaben hintereinander
    // in einer Übertragung landen – aber schnell genug, dass das andere Gerät es
    // gleich sieht.
    //
    // Wichtig: Läuft der Zeitgeber schon, wird er NICHT neu gestartet. Genau das
    // war einmal der Fehler – die Prüfung alle paar Sekunden setzte die Wartezeit
    // immer wieder zurück, solange noch etwas offen war. Der Zeitgeber lief damit
    // nie ab und es wurde nur beim Öffnen der App übertragen.
    const beiAenderung = () => {
      if (debounce) return
      if (pendingChangeCount() === 0) return
      debounce = window.setTimeout(() => { debounce = 0; void tick() }, 6000)
    }
    const beiSichtbar = () => { if (!document.hidden) void tick() }

    // Alle halbe Minute eine einzige kleine Nachfrage: Gibt es überhaupt etwas
    // Neues? Nur dann wird wirklich abgeglichen. So merkt das Gerät eine
    // Eingabe vom anderen Gerät binnen einer halben Minute, ohne dauernd
    // vierzig Tabellen abzufragen.
    const nachfragen = async () => {
      if (cancelled || busy || document.hidden) return
      if (await hasRemoteChanges(syncUrl, syncKey)) void tick()
    }

    void tick()
    const takt = setInterval(tick, 10 * 60 * 1000)
    const horchen = setInterval(() => { void nachfragen() }, 30 * 1000)
    const wache = setInterval(beiAenderung, 3000)
    window.addEventListener('online', tick)
    window.addEventListener('focus', beiSichtbar)
    document.addEventListener('visibilitychange', beiSichtbar)
    return () => {
      cancelled = true
      window.clearTimeout(debounce)
      clearInterval(takt); clearInterval(horchen); clearInterval(wache)
      window.removeEventListener('online', tick)
      window.removeEventListener('focus', beiSichtbar)
      document.removeEventListener('visibilitychange', beiSichtbar)
    }
  }, [ready, syncUrl, syncKey, syncEpoche])

  const storageMode = ready ? getStorageMode() : 'idb'
  const syncKonfiguriert = !!syncUrl && !!syncKey
  const syncAktiv = syncKonfiguriert && isSignedIn() && !!syncRolle()
  // Ohne diesen Hinweis sah ein Gerät, auf dem Server-Zugang eingetragen, aber
  // Anmeldung oder Rolle noch nicht abgeschlossen ist, GENAUSO aus wie eines,
  // das ganz bewusst rein lokal läuft – "gespeichert" stand in beiden Fällen
  // da. Genau das führte dazu, dass ein Gerät still vor sich hin lief, ohne
  // je etwas zu übertragen, ohne dass es auffiel.
  const syncFehltNoch = syncKonfiguriert && !syncAktiv
    ? (!isSignedIn() ? 'nicht angemeldet' : 'Rolle noch nicht gewählt')
    : null

  // Sperrbildschirm: einmal pro Tab entsperren, danach optional nach Untätigkeit.
  const [unlocked, setUnlocked] = useState(() => isUnlockedInSession())
  const lockAfter = data.settings.lock_after_minutes
  useEffect(() => {
    if (!data.settings.pin_hash || !unlocked || !lockAfter) return
    let timer = 0
    const arm = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { clearUnlocked(); setUnlocked(false) }, lockAfter * 60_000)
    }
    const events = ['pointerdown', 'keydown', 'visibilitychange']
    events.forEach((e) => window.addEventListener(e, arm))
    arm()
    return () => { window.clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, arm)) }
  }, [data.settings.pin_hash, unlocked, lockAfter])

  // Dieselbe Zahl wie auf „Heute": im Menü und als Zähler am App-Symbol.
  const heuteTag = todayString()
  const todayOpen = useMemo(
    () => tasksForDay(data.tasks, heuteTag).filter((t) => t.status !== 'done').length, [data.tasks, heuteTag])
  useEffect(() => { if (ready) zeigeZaehler(todayOpen) }, [ready, todayOpen])

  if (!ready) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="mark" style={{ width: 42, height: 42, borderRadius: 14, margin: '0 auto 14px' }} />
          <div className="muted small">LifeHub wird geladen…</div>
        </div>
      </div>
    )
  }

  // Auch prüfen, ob dieser Tab schon entsperrt ist: Wird die PIN gerade erst in den
  // Einstellungen gesetzt, ist der Sitzungsmerker gesetzt, der React-Zustand aber noch nicht –
  // sonst würde sich die App direkt nach dem Einrichten selbst aussperren.
  if (data.settings.pin_hash && !unlocked && !isUnlockedInSession()) {
    return <LockScreen settings={data.settings} onUnlock={() => { markUnlocked(); setUnlocked(true) }} />
  }

  if (error) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 24 }}>
        <div className="card" style={{ maxWidth: 480 }}>
          <h2>Die Datenbank konnte nicht geöffnet werden</h2>
          <p className="small muted">{error}</p>
          <p className="small">Deine Daten sind nicht verloren. Lade die Seite neu; wenn das nicht hilft, öffne die App
            in einem anderen Browserfenster oder stelle ein Backup wieder her.</p>
          <button className="btn btn-primary" onClick={() => location.reload()}>Neu laden</button>
        </div>
      </div>
    )
  }

  const currentScreen = () => {
    switch (route.area) {
      case 'heute': return <TodayScreen navigate={navigate} openQuickAdd={openQuickAdd} />
      case 'finanzen': return <FinanceScreen sub={route.sub} params={route.params} navigate={navigate} openQuickAdd={openQuickAdd} />
      case 'plan': return <PlannerScreen sub={route.sub} params={route.params} navigate={navigate} openQuickAdd={openQuickAdd} />
      case 'tracking': return <TrackingScreen sub={route.sub} navigate={navigate} />
      case 'turnen': return <BereichLaden bereich="turnen"><TurnenScreen sub={route.sub} params={route.params} navigate={navigate} /></BereichLaden>
      case 'einkauf': return <ShoppingScreen />
      case 'ziele': return <GoalsScreen />
      case 'analysen': return <AnalysisScreen sub={route.sub} navigate={navigate} />
      case 'suche': return <SearchScreen navigate={navigate} />
      case 'einstellungen': return <BereichLaden bereich="einstellungen"><SettingsScreen sub={route.sub} navigate={navigate} /></BereichLaden>
      default: return <TodayScreen navigate={navigate} openQuickAdd={openQuickAdd} />
    }
  }

  const aktiv = aktiverEintrag(route)

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><span className="mark" /> LifeHub</div>
        <nav className="nav">
          {NAV.map((n) => (
            <button key={n.area} className={`nav-item ${aktiv === n.area ? 'active' : ''}`} onClick={() => navigate(n.route)}>
              <NavSymbol n={n} /> {n.label}
              {n.area === 'plan' && todayOpen > 0 && <span className="count">{todayOpen}</span>}
            </button>
          ))}
          <div className="nav-title">Mehr</div>
          {NAV_MORE.map((n) => (
            <button key={n.area} className={`nav-item ${aktiv === n.area ? 'active' : ''}`} onClick={() => navigate(n.route)}>
              <NavSymbol n={n} /> {n.label}
            </button>
          ))}
        </nav>
        {/* Eine ruhige Zeile statt drei: gespeichert, abgeglichen, Projektadresse.
            Die Einzelheiten stehen unter Einstellungen › Konto & Synchronisation. */}
        <button className="seiten-status" onClick={() => navigate('#/einstellungen/sync')}
          title={syncFehler ?? (currentSession()?.email ? `angemeldet als ${currentSession()?.email}` : undefined)}>
          <span className="status-punkt" style={{
            background: !online ? 'var(--text-muted)'
              : syncAktiv && syncZustand === 'schema_unvollstaendig' ? 'var(--warning)'
              : syncAktiv && syncFehler ? 'var(--critical)'
              : syncFehltNoch ? 'var(--warning)'
              : saveState === 'saving' ? 'var(--text-muted)' : 'var(--good)',
          }} />
          <span className="seiten-status-text">
            {!online ? 'offline'
              : syncAktiv && syncZustand === 'schema_unvollstaendig' ? 'Server-Schema veraltet'
              : syncAktiv && syncZustand === 'teilweise' ? 'teilweise abgeglichen'
              : syncAktiv && syncFehler ? 'Abgleich fehlgeschlagen'
              : syncAktiv ? abgeglichenText(lastSync)
              : syncFehltNoch ? `Sync ${syncFehltNoch}`
              : saveState === 'saving' ? 'speichert …' : 'gespeichert'}
          </span>
        </button>
      </aside>

      <main className="main">
        {/* Ein Tipp auf die Kopfzeile springt an den Listenanfang – so wie man
            es vom iPhone kennt, wo man auf die Statuszeile tippt. */}
        <header className="topbar" onClick={() => nachObenScrollen(true)}
          title="Tippen springt nach ganz oben">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="mark" style={{ width: 22, height: 22, borderRadius: 7 }} />
            <strong style={{ letterSpacing: '-.02em' }}>
              {NAV.concat(NAV_MORE).find((n) => n.area === aktiv)?.label ?? 'LifeHub'}
            </strong>
          </div>
          <span style={{ flex: 1 }} />
          <span className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{
              width: 8, height: 8, borderRadius: '50%',
              background: !online ? 'var(--text-muted)' : saveState === 'saving' ? 'var(--warning)' : 'var(--good)',
            }} />
            {formatDay(todayString(), 'medium')}
          </span>
        </header>

        <div className="content" ref={inhalt}>
          {storageMode === 'memory' && (
            <div style={{
              margin: '14px 22px 0', padding: '11px 14px', borderRadius: 'var(--r-sm)',
              background: 'rgba(208,59,59,.10)', border: '1px solid var(--critical)', fontSize: 13.5,
            }}>
              <strong>Achtung: Dieser Browser speichert hier nichts dauerhaft.</strong>{' '}
              Deine Eingaben gehen beim Schließen verloren. Lade die Datei über einen Webserver
              (oder nutze die Windows-App), oder sichere deine Daten regelmäßig per Export.
              <button className="btn btn-sm" style={{ marginLeft: 10 }}
                onClick={() => download(`lifehub-sicherung-${timestampSuffix()}.json`, exportFullJson(), 'application/json')}>
                Jetzt sichern
              </button>
            </div>
          )}
          {currentScreen()}
        </div>
      </main>

      <button className="fab" onClick={() => openQuickAdd(route.area === 'finanzen' ? 'transaction' : undefined)} aria-label="Neu erfassen"><Icon name="plus" size={26} /></button>

      <nav className="mobile-nav" aria-label="Hauptnavigation">
        {NAV.map((n) => (
          <button key={n.area} className={aktiv === n.area ? 'active' : ''}
            aria-current={aktiv === n.area ? 'page' : undefined} onClick={() => navigate(n.route)}>
            <span className="ico"><Icon name={n.icon} size={21} /></span>{n.label}
          </button>
        ))}
        <button className={NAV_MORE.some((n) => n.area === aktiv) ? 'active' : ''}
          aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <span className="ico"><Icon name="mehr" size={21} /></span>Mehr
        </button>
      </nav>

      <Modal open={moreOpen} title="Mehr" onClose={() => setMoreOpen(false)}>
        <div className="list mehr-liste">
          {NAV_MORE.map((n) => (
            <button key={n.area} className={`list-row${aktiv === n.area ? ' aktiv' : ''}`}
              aria-current={aktiv === n.area ? 'page' : undefined} onClick={() => navigate(n.route)}>
              <NavSymbol n={n} groesse={20} />
              <span className="list-main"><span className="list-title">{n.label}</span></span>
              <span className="muted"><Icon name="pfeil-rechts" size={16} /></span>
            </button>
          ))}
        </div>
      </Modal>

      <QuickAdd open={quickOpen} onClose={() => setQuickOpen(false)} initialKind={quickKind} />

      <div className="toasts">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.text}
            {t.undo && <button onClick={() => { t.undo!(); dismissToast(t.id) }}>Rückgängig</button>}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ Sperrbildschirm */

function LockScreen({ settings, onUnlock }: {
  settings: { pin_hash: string; pin_salt: string }
  onUnlock: () => void
}) {
  const [pin, setPin] = useState('')
  const [wrong, setWrong] = useState(false)
  const [checking, setChecking] = useState(false)

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (checking || pin.length < 4) return
    setChecking(true)
    const ok = await verifyPin(pin, settings.pin_salt, settings.pin_hash)
    setChecking(false)
    if (ok) onUnlock()
    else { setWrong(true); setPin('') }
  }

  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 24 }}>
      <form className="card" style={{ maxWidth: 340, width: '100%', textAlign: 'center' }} onSubmit={submit}>
        <div className="mark" style={{ width: 42, height: 42, borderRadius: 14, margin: '0 auto 14px' }} />
        <h2 style={{ marginBottom: 4 }}>LifeHub ist gesperrt</h2>
        <p className="small muted" style={{ marginBottom: 16 }}>Gib deine PIN ein, um weiterzuarbeiten.</p>
        <input className="input" type="password" inputMode="numeric" autoFocus autoComplete="off"
          style={{ textAlign: 'center', fontSize: 24, letterSpacing: 8 }}
          value={pin} maxLength={12}
          onChange={(e) => { setPin(e.target.value.replace(/[^0-9]/g, '')); setWrong(false) }} />
        {wrong && <div className="small mt8" style={{ color: 'var(--critical)' }}>Falsche PIN.</div>}
        <button className="btn btn-primary mt16" style={{ width: '100%' }} type="submit"
          disabled={checking || pin.length < 4}>
          {checking ? 'Wird geprüft …' : 'Entsperren'}
        </button>
      </form>
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
