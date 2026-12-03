/**
 * EINSTELLUNGEN · BUCHEN BEIM KAUF – Zugang für Kurzbefehle am iPhone.
 * Der Zugang kann nur Ausgaben eintragen, nichts lesen und nichts ändern.
 */
import { useState } from 'react'
import { Card, Collapsible, Confirm, Modal } from '../../ui/components'
import { useData, useMutations } from '../../state/store'
import { formatDay } from '../../core/dates'
import { resolvedSyncUrl } from '../../sync/config'
import { erzeugeToken, tokenAbdruck } from '../../../supabase/functions/_shared/importToken'

export function BuchenKarte() {
  const data = useData()
  const m = useMutations()
  const [token, setToken] = useState<string | null>(null)
  const [widerruf, setWiderruf] = useState<any | null>(null)
  const zugaenge = (data.importTokens ?? []).filter((t: any) => !t.deleted_at && !t.revoked_at && t.scope === 'buchung')
  const adresse = `${resolvedSyncUrl(data.settings.sync_url ?? '')}/functions/v1/planer/buchung`
  const konten = data.accounts.filter((a) => !a.deleted_at && a.is_active)

  const erzeugen = async () => {
    const neu = erzeugeToken()
    const hash = await tokenAbdruck(neu)
    m.create('import_tokens', { label: 'Buchen', token_hash: hash, scope: 'buchung', last_used_at: null, revoked_at: null }, 'Zugang angelegt')
    setToken(neu)
  }
  const kopieren = (was: string, name: string) => navigator.clipboard?.writeText(was).then(
    () => m.toast(`${name} kopiert`), () => m.toast('Kopieren hat nicht geklappt – bitte im Feld markieren.'))

  return (
    <Card title="Buchen beim Kauf" sub="Der Kauf steht sofort in LifeHub, du bekommst eine Mitteilung zum Prüfen.">
      <Collapsible label="Kurzbefehl „Ausgabe“: geht mit jeder Karte und bar">
        <ol className="mitteilung-schritte">
          <li>Unten auf „Zugang anlegen“ tippen. Adresse und Zugang kopieren.</li>
          <li>App <strong>Kurzbefehle</strong> → <strong>+</strong>. Name: <strong>Ausgabe</strong>.</li>
          <li>Aktion <strong>Nach Eingabe fragen</strong>, Typ <strong>Text</strong>, Frage „Betrag?“. (Bei „Zahl“ kann das Komma verloren gehen.)</li>
          <li>Noch einmal <strong>Nach Eingabe fragen</strong>, Typ <strong>Text</strong>, Frage „Wo gekauft?“.</li>
          <li>Aktion <strong>Liste</strong> mit deinen Konten: {konten.map((a) => a.name).join(', ')}. Danach <strong>Aus Liste auswählen</strong>.</li>
          <li>Aktion <strong>Inhalte von URL abrufen</strong>: Adresse einfügen, Methode <strong>POST</strong>, Haupttext <strong>JSON</strong>. Vier Textfelder: <code>zugang</code> (einfügen), <code>betrag</code> und <code>haendler</code> (die zwei Eingaben), <code>konto</code> (gewähltes Objekt).</li>
          <li><strong>Wert für Schlüssel abrufen</strong> mit <code>text</code>, danach <strong>Mitteilung anzeigen</strong>.</li>
          <li>Auf den Home-Bildschirm legen, der Aktionstaste geben oder „Hey Siri, Ausgabe“ sagen.</li>
        </ol>
      </Collapsible>
      <Collapsible label="Von selbst beim Bezahlen mit Apple Pay">
        <ol className="mitteilung-schritte">
          <li>Kurzbefehle → <strong>Automation</strong> → <strong>+</strong> → <strong>Wallet</strong> (früher „Transaktion“).</li>
          <li>Eine Karte auswählen und <strong>Sofort ausführen</strong> einschalten.</li>
          <li>Aktion <strong>Inhalte von URL abrufen</strong> wie oben. <code>betrag</code> und <code>haendler</code> kommen aus der Kurzbefehleingabe, <code>konto</code> ist der Kontoname als fester Text.</li>
          <li>Für jede Karte eine eigene Automation.</li>
        </ol>
        <div className="small muted mt8">Geht nur mit Karten, die in Apple Wallet sind. Manchmal lässt das iPhone einen Kauf aus: dann den Kurzbefehl „Ausgabe“ nehmen.</div>
      </Collapsible>
      <div className="row mt12"><button className="btn btn-primary" onClick={erzeugen}>Zugang anlegen</button></div>
      {zugaenge.length > 0 && (
        <div className="list mt12">
          {zugaenge.map((t: any) => (
            <div className="list-row" key={t.id}>
              <span className="list-main">
                <span className="list-title">Zugang zum Buchen</span>
                <span className="list-sub">angelegt {formatDay(String(t.created_at).slice(0, 10))}</span>
              </span>
              <button className="btn btn-sm btn-ghost" onClick={() => setWiderruf(t)}>Widerrufen</button>
            </div>
          ))}
        </div>
      )}
      {token && (
        <Modal open title="Zugang zum Buchen" onClose={() => setToken(null)}
          footer={<><span style={{ flex: 1 }} /><button className="btn btn-primary" onClick={() => setToken(null)}>Fertig</button></>}>
          <div className="hint-box small mb16">
            Der Zugang wird nur jetzt angezeigt. Gib ihn nicht weiter. Er kann nur Ausgaben eintragen, nichts lesen.
            Er wirkt, sobald LifeHub einmal abgeglichen hat.
          </div>
          {([['Adresse', adresse], ['Zugang', token]] as const).map(([name, wert]) => (
            <div className="field" key={name}>
              <span className="field-label">{name}</span>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input mono" readOnly value={wert} aria-label={name} onFocus={(e) => e.currentTarget.select()} />
                <button className="btn" onClick={() => kopieren(wert, name)}>Kopieren</button>
              </div>
            </div>
          ))}
        </Modal>
      )}
      <Confirm open={!!widerruf} title="Zugang widerrufen?" message="Kurzbefehle mit diesem Zugang tragen danach nichts mehr ein." confirmLabel="Widerrufen" danger
        onCancel={() => setWiderruf(null)}
        onConfirm={() => { m.patch('import_tokens', widerruf.id, { revoked_at: new Date().toISOString() }, 'Zugang widerrufen'); setWiderruf(null) }} />
    </Card>
  )
}
