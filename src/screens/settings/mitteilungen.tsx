/**
 * EINSTELLUNGEN · MITTEILUNGEN & WIDGET – was sich wann meldet, dieses Gerät
 * an- und abmelden, Widget fürs iPhone einrichten.
 */
import { useEffect, useState } from 'react'
import { Card, Chips, Confirm, Field, Modal } from '../../ui/components'
import { useData, useMutations } from '../../state/store'
import { formatDay } from '../../core/dates'
import { ERINNERUNG_STANDARD, type ErinnerungsRegeln } from '../../core/erinnerungen'
import { resolvedSyncUrl } from '../../sync/config'
import { ausschalten, einschalten, lage, probe, type Lage } from '../../sync/planer'
import { erzeugeToken, tokenAbdruck } from '../../../supabase/functions/_shared/importToken'
import { BuchenKarte } from './buchenkarte'
import widgetSkript from '../../widget/lifehubWidget.js?raw'

const LAGE_TEXT: Record<Lage, string> = {
  an: 'Mitteilungen sind auf diesem Gerät eingeschaltet.',
  aus: 'Mitteilungen sind auf diesem Gerät noch aus.',
  verboten: 'Mitteilungen sind für LifeHub verboten. Auf dem iPhone: Einstellungen → Mitteilungen → LifeHub → erlauben.',
  erst_installieren: 'Öffne LifeHub über das Symbol auf dem Home-Bildschirm. Fehlt es: in Safari auf Teilen tippen, dann „Zum Home-Bildschirm“.',
  nur_webfassung: 'In der PC-Datei gehen keine Mitteilungen. Richte sie auf dem iPhone ein.',
  geht_nicht: 'Dieser Browser kann keine Mitteilungen anzeigen. Auf dem iPhone braucht es iOS 16.4 oder neuer.',
}

export function MitteilungenTab() {
  return <div className="stapel"><GeraetKarte /><RegelnKarte /><BuchenKarte /><WidgetKarte /></div>
}

function GeraetKarte() {
  const data = useData()
  const m = useMutations()
  const [stand, setStand] = useState<Lage | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const { sync_url: url, sync_key: key } = data.settings
  useEffect(() => { void lage().then(setStand) }, [])

  const tu = async (was: () => Promise<void>, ok: string) => {
    setLaeuft(true); setFehler(null)
    try { await was(); m.toast(ok) } catch (e: any) { setFehler(String(e?.message ?? e)) }
    setStand(await lage()); setLaeuft(false)
  }
  return (
    <Card title="Dieses Gerät" sub="Mitteilungen kommen auch, wenn LifeHub geschlossen ist.">
      <div className={`hint-box small mb16${stand === 'verboten' ? ' crit' : ''}`}>{stand ? LAGE_TEXT[stand] : 'Wird geprüft …'}</div>
      {fehler && <div className="hint-box crit small mb16" role="alert">{fehler}</div>}
      <div className="row">
        {stand === 'aus' && (
          <button className="btn btn-primary" disabled={laeuft}
            onClick={() => tu(() => einschalten(url, key), 'Mitteilungen sind an')}>
            {laeuft ? 'Einen Moment …' : 'Mitteilungen einschalten'}
          </button>
        )}
        {stand === 'an' && (
          <>
            <button className="btn btn-primary" disabled={laeuft}
              onClick={() => tu(() => probe(url, key), 'Probemitteilung ist unterwegs')}>Probemitteilung schicken</button>
            <button className="btn" disabled={laeuft} onClick={() => tu(() => ausschalten(url, key), 'Mitteilungen sind aus')}>Ausschalten</button>
          </>
        )}
      </div>
    </Card>
  )
}

function RegelnKarte() {
  const data = useData()
  const m = useMutations()
  const r: ErinnerungsRegeln = { ...ERINNERUNG_STANDARD, ...data.settings.erinnerungen }
  const setze = (x: Partial<ErinnerungsRegeln>) => m.setSetting('erinnerungen', { ...r, ...x })
  return (
    <Card title="Wann sich LifeHub meldet" sub="Gilt für alle Termine. Am einzelnen Termin lässt sich davon abweichen.">
      <label className="schalter-zeile">
        <input type="checkbox" checked={r.an} onChange={(e) => setze({ an: e.target.checked })} />
        <span className="schalter-text"><span className="schalter-titel">An Termine erinnern</span></span>
      </label>
      {r.an && (
        <>
          <div className="grid grid-2 keep2 mt12">
            <Field label="Am Tag vorher um">
              <input className="input" type="time" value={r.vortagZeit} onChange={(e) => { if (e.target.value) setze({ vortagZeit: e.target.value }) }} />
            </Field>
            <Field label="Ganztägige: am Tag um">
              <input className="input" type="time" value={r.ganztagsZeit} onChange={(e) => { if (e.target.value) setze({ ganztagsZeit: e.target.value }) }} />
            </Field>
          </div>
          <Field label="Am Tag selbst, vor dem Termin" hint="Steht am Termin eine Fahrzeit, kommt die Mitteilung um die Fahrzeit früher.">
            <Chips size="sm" value={r.vorlauf} onChange={(v) => setze({ vorlauf: v })}
              options={[15, 30, 60, 90, 120].map((v) => ({ value: v, label: v < 60 ? `${v} min` : v === 90 ? '1,5 Std.' : `${v / 60} Std.` }))} />
          </Field>
          <label className="schalter-zeile">
            <input type="checkbox" checked={r.aufgaben} onChange={(e) => setze({ aufgaben: e.target.checked })} />
            <span className="schalter-text">
              <span className="schalter-titel">Auch Aufgaben melden</span>
              <span className="small muted">Aufgaben mit Uhrzeit zur Uhrzeit, Fristen am Vortag und am letzten Tag.</span>
            </span>
          </label>
        </>
      )}
    </Card>
  )
}

function WidgetKarte() {
  const data = useData()
  const m = useMutations()
  const [skript, setSkript] = useState<string | null>(null)
  const [widerruf, setWiderruf] = useState<any | null>(null)
  const zugaenge = (data.importTokens ?? []).filter((t: any) => !t.deleted_at && !t.revoked_at && t.scope === 'planer')

  const erzeugen = async () => {
    const token = erzeugeToken()
    const hash = await tokenAbdruck(token)
    m.create('import_tokens', { label: 'Widget', token_hash: hash, scope: 'planer', last_used_at: null, revoked_at: null }, 'Zugang angelegt')
    setSkript(widgetSkript
      .replace('__ADRESSE__', `${resolvedSyncUrl(data.settings.sync_url ?? '')}/functions/v1/planer`)
      .replace('__ZUGANG__', token))
  }
  const kopieren = () => navigator.clipboard?.writeText(skript!).then(
    () => m.toast('Skript kopiert'), () => m.toast('Kopieren hat nicht geklappt – bitte im Feld markieren.'))

  return (
    <Card title="Widget auf dem iPhone" sub="Tagesplan und To-dos auf dem Home-Bildschirm, zum Abhaken.">
      <ol className="mitteilung-schritte">
        <li>Die App <strong>Scriptable</strong> aus dem App Store laden (kostenlos).</li>
        <li>Hier auf „Skript erzeugen“ tippen und das Skript kopieren.</li>
        <li>In Scriptable auf <strong>+</strong> tippen, einfügen, oben den Namen auf <strong>LifeHub</strong> setzen, einmal auf ▶ tippen und den Zugriff auf Erinnerungen erlauben.</li>
        <li>Home-Bildschirm lange drücken → <strong>+</strong> → Scriptable → großes Widget. Lange auf das Widget drücken → „Widget bearbeiten“ → Skript <strong>LifeHub</strong>.</li>
        <li>Zum Abhaken direkt auf dem Home-Bildschirm zusätzlich das Widget der App <strong>Erinnerungen</strong> hinzufügen und dort die Liste <strong>LifeHub</strong> wählen.</li>
      </ol>
      <div className="row mt12">
        <button className="btn btn-primary" onClick={erzeugen}>Skript erzeugen</button>
      </div>
      {zugaenge.length > 0 && (
        <div className="list mt12">
          {zugaenge.map((t: any) => (
            <div className="list-row" key={t.id}>
              <span className="list-main">
                <span className="list-title">Widget-Zugang</span>
                <span className="list-sub">angelegt {formatDay(String(t.created_at).slice(0, 10))}</span>
              </span>
              <button className="btn btn-sm btn-ghost" onClick={() => setWiderruf(t)}>Widerrufen</button>
            </div>
          ))}
        </div>
      )}
      {skript && (
        <Modal open title="Widget-Skript" onClose={() => setSkript(null)}
          footer={<><span style={{ flex: 1 }} /><button className="btn btn-primary" onClick={kopieren}>Kopieren</button></>}>
          <div className="hint-box small mb16">
            Das Skript enthält deinen Zugang und wird nur jetzt angezeigt. Gib es nicht weiter. Es kann nur den Tagesplan lesen und Aufgaben abhaken.
            Es wirkt, sobald LifeHub einmal abgeglichen hat.
          </div>
          <textarea className="textarea mono" readOnly rows={8} value={skript} aria-label="Widget-Skript" onFocus={(e) => e.currentTarget.select()} />
        </Modal>
      )}
      <Confirm open={!!widerruf} title="Zugang widerrufen?" message="Das Widget mit diesem Zugang zeigt danach nichts mehr an." danger
        onCancel={() => setWiderruf(null)}
        onConfirm={() => { m.patch('import_tokens', widerruf.id, { revoked_at: new Date().toISOString() }, 'Zugang widerrufen'); setWiderruf(null) }} />
    </Card>
  )
}
