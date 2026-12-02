/**
 * Mitteilungen auf diesem Gerät an- und abmelden (Edge Function `planer`).
 *
 * Auf dem iPhone geht das nur, wenn LifeHub als Symbol auf dem Home-Bildschirm
 * liegt und von dort geöffnet wurde – und die Erlaubnis darf nur nach einem
 * Antippen erfragt werden. `lage()` sagt, woran es gerade hängt.
 */
import { accessToken } from './auth'
import { resolvedSyncKey, resolvedSyncUrl } from './config'

export type Lage = 'an' | 'aus' | 'verboten' | 'erst_installieren' | 'nur_webfassung' | 'geht_nicht'

export async function lage(): Promise<Lage> {
  if (!location.protocol.startsWith('http')) return 'nur_webfassung'
  const alsApp = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !alsApp) return 'erst_installieren'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'geht_nicht'
  if (Notification.permission === 'denied') return 'verboten'
  const reg = await navigator.serviceWorker.getRegistration()
  const abo = await reg?.pushManager.getSubscription()
  return abo && Notification.permission === 'granted' ? 'an' : 'aus'
}

const FEHLER: Record<string, string> = {
  nicht_angemeldet: 'Melde LifeHub zuerst unter „Konto & Synchronisation“ an.',
  nicht_angemeldet_geraet: 'Der Server kennt dieses Gerät nicht mehr. Schalte Mitteilungen einmal aus und wieder ein.',
  endpoint_ungueltig: 'Dieser Browser nutzt einen Mitteilungsdienst, den LifeHub nicht kennt.',
  nicht_eingerichtet: 'Der Server ist noch nicht eingerichtet (Funktion „planer“ und 0003_planer.sql fehlen).',
}

async function ruf(url: string, key: string, pfad: string, rumpf?: unknown): Promise<any> {
  const basis = resolvedSyncUrl(url), anon = resolvedSyncKey(key)
  const token = await accessToken(basis, anon)
  if (!token) throw new Error(FEHLER.nicht_angemeldet)
  let res: Response
  try {
    res = await fetch(`${basis}/functions/v1/planer/${pfad}`, {
      method: rumpf === undefined ? 'GET' : 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
    })
  } catch { throw new Error('Der Server ist nicht erreichbar. Prüfe die Internetverbindung.') }
  const j = await res.json().catch(() => ({}))
  if (res.ok) return j
  // Ohne veröffentlichte Funktion antwortet Supabase selbst mit 404.
  if ((res.status === 404 && !j.fehler) || j.fehler === 'serverfehler') throw new Error(FEHLER.nicht_eingerichtet)
  throw new Error(FEHLER[j.fehler] ?? `Das hat nicht geklappt (${j.fehler ?? res.status}).`)
}

function ausB64url(s: string): Uint8Array<ArrayBuffer> {
  const roh = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(roh, (c) => c.charCodeAt(0))
}

/** Muss direkt aus einem Antippen heraus aufgerufen werden. */
export async function einschalten(url: string, key: string): Promise<void> {
  // Zuerst die Erlaubnis: Nach einem Netzaufruf gilt das Antippen auf dem
  // iPhone nicht mehr als Antippen, und die Frage erscheint nie.
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('Mitteilungen sind nicht erlaubt. Ändern kannst du das in den iPhone-Einstellungen unter Mitteilungen → LifeHub.')
  }
  const { publicKey } = await ruf(url, key, 'schluessel')
  const reg = await navigator.serviceWorker.ready
  const schluessel = ausB64url(publicKey)
  let abo = await reg.pushManager.getSubscription()
  const alt = abo?.options.applicationServerKey
  if (abo && alt && new Uint8Array(alt).join() !== schluessel.join()) { await abo.unsubscribe(); abo = null }
  abo ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: schluessel })
  const geraet = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'Computer'
  await ruf(url, key, 'abo', { ...abo.toJSON(), geraet })
}

export async function ausschalten(url: string, key: string): Promise<void> {
  const reg = await navigator.serviceWorker.ready
  const abo = await reg.pushManager.getSubscription()
  if (!abo) return
  await ruf(url, key, 'abo/loeschen', { endpoint: abo.endpoint })
  await abo.unsubscribe()
}

export async function probe(url: string, key: string): Promise<void> {
  const reg = await navigator.serviceWorker.ready
  const abo = await reg.pushManager.getSubscription()
  if (!abo) throw new Error(FEHLER.nicht_angemeldet_geraet)
  await ruf(url, key, 'abo/test', { endpoint: abo.endpoint })
}

/** Zahl der offenen Aufgaben am App-Symbol. Wo es das nicht gibt, passiert nichts. */
export function zeigeZaehler(offen: number): void {
  const n = navigator as any
  try { (offen > 0 ? n.setAppBadge?.(offen) : n.clearAppBadge?.())?.catch?.(() => undefined) } catch { /* Zusatz */ }
}
