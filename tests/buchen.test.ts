import { describe, expect, it } from 'vitest'
import { bestaetigt, betragAusText, doppelte, fehlt, haendlerKern, haeufigeKaeufe, paarSchluessel, pruefStand, vorschlagFuer, zuKlaeren } from '../src/core/buchen'
import { mergeRows } from '../src/sync/engine'

const tx = (x: any = {}) => ({
  id: 'a', type: 'expense', booked_on: '2026-07-22', amount_cents: 2217, account_id: 'giro', to_account_id: null, category_id: 'k',
  merchant: 'Jet', description: null, note: null, status: 'booked', recurring_id: null, external_ref: null, deleted_at: null, ...x,
}) as any

describe('Betrag aus dem Kurzbefehl', () => {
  it.each([['5,95 €', 595], ['€12.34', 1234], [5.95, 595], ['-5,95', 595], ['1.234,56 €', 123456], ['1,234.56', 123456], ['1.234', 123400],
    ['12', 1200], ['12,5', 1250], ['€ 8,00', 800], ['', null], [null, null], ['abc', null], ['0,00', null]])('%s', (a, b) => {
    expect(betragAusText(a)).toBe(b)
  })
})
describe('Händler', () => {
  it('erkennt denselben Laden in anderer Schreibweise', () => {
    expect(haendlerKern('KAUFLAND MUSTERSTADT')).toBe(haendlerKern('Kaufland'))
    expect(haendlerKern('JET-SB-Tankstelle')).toBe(haendlerKern('Jet '))
    expect(haendlerKern(null)).toBe('')
  })
  it('schlägt vor, was meistens galt, und nie ohne Händler', () => {
    const alle = [tx(), tx({ category_id: 'sprit' }), tx({ category_id: 'sprit', account_id: 'karte' }), tx({ category_id: 'x', deleted_at: '2026' })]
    expect(vorschlagFuer('JET Musterstadt', 'expense', alle)).toEqual({ category_id: 'sprit', account_id: 'giro' })
    expect(vorschlagFuer('', 'expense', alle)).toBeNull()
    expect(vorschlagFuer('Jet', 'income', alle)).toBeNull()
  })
  it('zeigt häufige Käufe ohne Abos', () => {
    const l = haeufigeKaeufe([tx(), tx({ id: 'b', amount_cents: 999 }), tx({ merchant: 'Fest' }), tx({ merchant: 'Fest' }), tx({ merchant: 'Abo', recurring_id: 'r' }), tx({ merchant: 'Abo', recurring_id: 'r' }), tx({ merchant: 'Einmal' })], '2026-08-01')
    expect(l).toEqual([{ merchant: 'Jet', account_id: 'giro', category_id: 'k' }])
  })
})
describe('Klären', () => {
  it('nennt, was fehlt', () => {
    expect(fehlt(tx())).toEqual([])
    expect(fehlt(tx({ category_id: null }))).toEqual(['kategorie'])
    expect(fehlt(tx({ merchant: ' ' }))).toEqual(['wofuer'])
    expect(fehlt(tx({ external_ref: 'auto:1' }))).toEqual(['bestaetigen'])
    expect(fehlt(tx({ external_ref: bestaetigt('auto:1') }))).toEqual([])
    expect(bestaetigt(null)).toBeNull()
  })
  it('lässt Umbuchungen, Geplantes und Korrekturen in Ruhe', () => {
    expect(zuKlaeren([tx({ type: 'transfer', category_id: null }), tx({ status: 'planned', category_id: null }),
      tx({ category_id: null, merchant: null, description: 'Korrektur Kassensturz' })])).toEqual([])
  })
})
describe('Doppelte', () => {
  const a = tx(), b = tx({ id: 'b', merchant: 'Tankstelle', booked_on: '2026-07-24' })
  it('findet denselben Kauf unter zwei Namen', () => expect(doppelte([a, b], [], '2026-07-01')).toHaveLength(1))
  it('meldet ein bestätigtes Paar nicht wieder', () => expect(doppelte([a, b], [paarSchluessel('b', 'a')], '2026-07-01')).toEqual([]))
  it('meldet nichts Entferntes, Gelöschtes, anderes Konto oder Kleinstbeträge', () => {
    for (const x of [{ booked_on: '2026-07-26' }, { deleted_at: 'x' }, { account_id: 'karte' }, { type: 'income' }, { amount_cents: 2218 }]) {
      expect(doppelte([a, { ...b, ...x }], [], '2026-07-01')).toEqual([])
    }
    expect(doppelte([tx({ amount_cents: 250 }), { ...b, amount_cents: 250 }], [], '2026-07-01')).toEqual([])
  })
})
it('sagt, wann ein Konto zuletzt geprüft wurde', () => {
  expect(pruefStand(null, '2026-12-03')).toEqual({ text: 'noch nicht geprüft', faellig: true })
  expect(pruefStand({ day: '2026-12-03' }, '2026-12-03').text).toBe('heute geprüft')
  expect(pruefStand({ day: '2026-11-30' }, '2026-12-03')).toEqual({ text: 'vor 3 Tagen geprüft', faellig: false })
  expect(pruefStand({ day: '2026-10-01' }, '2026-12-03').faellig).toBe(true)
})
it('hängt beim Abgleich nie zwei JSON-Fassungen aneinander', () => {
  const j = (n: number) => JSON.stringify({ order: ['eine', 'zwei', 'drei', 'vier', 'fuenf'], n })
  const z = (n: number, zeit: string) => ({ id: 's', key: 'layout_prefs', value_json: j(n), updated_at: zeit, version: 1 })
  const { merged } = mergeRows('settings', z(1, '2026-12-02T00:00:00Z'), z(2, '2026-12-03T00:00:00Z')) as any
  expect(JSON.parse(merged.value_json).n).toBe(2)
})
