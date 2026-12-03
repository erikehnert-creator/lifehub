/**
 * FINANZEN · KLÄREN – was noch bestätigt oder beschrieben werden muss, und
 * was doppelt aussieht. Ist hier nichts, ist die Buchführung in Ordnung.
 */
import { useMemo, useState } from 'react'
import { Card, Empty, Modal } from '../../ui/components'
import { useData, useMutations } from '../../state/store'
import { formatMoney } from '../../core/money'
import { addDays, formatDay, todayString } from '../../core/dates'
import { bestaetigt, doppelte, fehlt, paarSchluessel, vorschlagFuer, zuKlaeren } from '../../core/buchen'
import type { Transaction } from '../../core/types'
import { TransactionForm } from '../QuickAdd'

/** Doppelte sucht LifeHub im letzten Jahr – ältere Paare sind längst geklärt. */
export function useKlaeren() {
  const data = useData()
  return useMemo(() => {
    const offen = zuKlaeren(data.transactions)
    const paare = doppelte(data.transactions, data.settings.keine_doppelten ?? [], addDays(todayString(), -365))
    return { offen, paare, anzahl: offen.length + paare.length }
  }, [data.transactions, data.settings.keine_doppelten])
}

const SEITE = 15

export function KlaerenTab() {
  const data = useData()
  const m = useMutations()
  const { offen, paare } = useKlaeren()
  const [limit, setLimit] = useState(SEITE)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const konto = useMemo(() => new Map(data.accounts.map((a) => [a.id, a.name])), [data.accounts])

  const zeile = (t: Transaction) => (
    <div className="klaer-zeile">
      <button className="list-main" style={{ textAlign: 'left' }} onClick={() => setEditing(t)}>
        <span className="list-title">{t.merchant || t.description || (t.type === 'transfer' ? 'Umbuchung' : 'Ohne Angabe')}</span>
        <span className="list-sub">{formatDay(t.booked_on)} · {konto.get(t.account_id) ?? '?'}{t.merchant && t.description ? ` · ${t.description}` : ''}</span>
      </button>
      <button className="btn btn-sm" onClick={() => m.remove('transactions', t.id, 'Buchung gelöscht')}>Löschen</button>
    </div>
  )

  return (
    <div className="stapel">
      {paare.length > 0 && (
        <Card title={`Sieht doppelt aus (${paare.length})`} sub="Gleiches Konto, gleicher Betrag, höchstens drei Tage auseinander.">
          {paare.slice(0, limit).map(([a, b]) => (
            <div className="klaer-karte" key={paarSchluessel(a.id, b.id)}>
              <strong className="mono">{formatMoney(a.amount_cents)}</strong>
              {zeile(a)}{zeile(b)}
              <button className="btn btn-sm btn-ghost"
                onClick={() => m.setSetting('keine_doppelten', [...(data.settings.keine_doppelten ?? []), paarSchluessel(a.id, b.id)])}>
                Beide sind richtig
              </button>
            </div>
          ))}
        </Card>
      )}
      {offen.length > 0 && (
        <Card title={`Noch offen (${offen.length})`} sub="Kategorie und Wofür ergänzen, dann auf „Passt“ tippen.">
          {offen.slice(0, limit).map((t) => <Offen key={t.id} t={t} konto={konto.get(t.account_id) ?? '?'} onEdit={() => setEditing(t)} />)}
        </Card>
      )}
      {Math.max(offen.length, paare.length) > limit && (
        <button className="btn" onClick={() => setLimit(limit + SEITE)}>Weitere anzeigen</button>
      )}
      {offen.length + paare.length === 0 && (
        <Empty icon="✅" title="Alles geklärt" hint="Jede Buchung hat eine Kategorie und eine Angabe, nichts sieht doppelt aus." />
      )}
      {editing && (
        <Modal open title="Buchung bearbeiten" onClose={() => setEditing(null)}>
          <TransactionForm tx={editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  )
}

function Offen({ t, konto, onEdit }: { t: Transaction; konto: string; onEdit: () => void }) {
  const data = useData()
  const m = useMutations()
  const cats = data.categories.filter((c) => !c.deleted_at && c.kind === (t.type === 'income' ? 'income' : 'expense'))
  const vorschlag = useMemo(
    () => vorschlagFuer(t.merchant ?? '', t.type, data.transactions)?.category_id ?? null,
    [t.merchant, t.type, data.transactions])
  const haeufig = useMemo(() => {
    const z = new Map<string, number>()
    for (const x of data.transactions) if (!x.deleted_at && x.type === t.type && x.category_id) z.set(x.category_id, (z.get(x.category_id) ?? 0) + 1)
    return [...z].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  }, [data.transactions, t.type])
  const [kategorie, setKategorie] = useState(t.category_id ?? vorschlag ?? '')
  const [wofuer, setWofuer] = useState(t.description ?? '')
  const chips = [...new Set([t.category_id, vorschlag, ...haeufig])]
    .map((id) => cats.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c).slice(0, 5)
  const fertig = !!kategorie && (!!t.merchant?.trim() || !!wofuer.trim())

  return (
    <div className="klaer-karte">
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <button className="list-main" style={{ textAlign: 'left' }} onClick={onEdit}>
          <span className="list-title">{t.merchant || t.description || 'Ohne Angabe'}</span>
          <span className="list-sub">{formatDay(t.booked_on)} · {konto}{fehlt(t).includes('bestaetigen') ? ' · automatisch gebucht' : ''}</span>
        </button>
        <span className={`list-amount ${t.type === 'income' ? 'up' : ''}`}>{t.type === 'income' ? '+' : '−'}{formatMoney(t.amount_cents)}</span>
      </div>
      {t.note?.startsWith('Konto nicht erkannt') && <div className="small muted">{t.note}. Bitte das Konto prüfen.</div>}
      <div className="chips mt8">
        {chips.map((c) => (
          <button key={c.id} type="button" className={`chip sm${kategorie === c.id ? ' active' : ''}`} aria-pressed={kategorie === c.id}
            onClick={() => setKategorie(c.id)}>{c.icon ? c.icon + ' ' : ''}{c.name}</button>
        ))}
        <select className="select klaer-andere" aria-label="Andere Kategorie" value={chips.some((c) => c.id === kategorie) ? '' : kategorie}
          onChange={(e) => setKategorie(e.target.value)}>
          <option value="">Andere …</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="row mt8" style={{ flexWrap: 'nowrap' }}>
        <input className="input" aria-label="Wofür?" placeholder="Wofür?" value={wofuer} onChange={(e) => setWofuer(e.target.value)} />
        <button className="btn btn-primary" disabled={!fertig} onClick={() => m.patch('transactions', t.id, {
          category_id: kategorie, description: wofuer.trim() || null, external_ref: bestaetigt(t.external_ref),
        }, 'Geklärt')}>Passt</button>
      </div>
    </div>
  )
}
