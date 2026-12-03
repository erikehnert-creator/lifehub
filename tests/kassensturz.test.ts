import { describe, expect, it } from 'vitest'
import { ursachen } from '../src/core/kassensturz'

const tx = (x: any = {}) => ({
  id: 'a', type: 'expense', booked_on: '2026-11-10', amount_cents: 6075, account_id: 'giro', to_account_id: null,
  status: 'booked', deleted_at: null, ...x,
}) as any
const suche = (txs: any[], diff: number) => ursachen(txs, 'giro', diff, '2026-11-01', '2026-11-30')

describe('Kassensturz: mögliche Ursachen', () => {
  it('findet die Buchung, die zu viel ist', () => {
    expect(suche([tx(), tx({ id: 'b', amount_cents: 100 })], 6075)).toEqual([{ art: 'zuviel', tx: tx() }])
  })
  it('findet den Zahlendreher in beide Richtungen', () => {
    expect(suche([tx()], 18)).toMatchObject([{ art: 'zahlendreher', neuerBetrag: 6057 }])
    expect(suche([tx({ amount_cents: 6057 })], -18)).toMatchObject([{ art: 'zahlendreher', neuerBetrag: 6075 }])
    expect(suche([tx({ type: 'income' })], -18)).toMatchObject([{ art: 'zahlendreher', neuerBetrag: 6057 }])
  })
  it('findet Einnahme statt Ausgabe', () => {
    expect(suche([tx({ type: 'income' })], -12150)).toMatchObject([{ art: 'richtung' }])
  })
  it('zählt eine Umbuchung auf das Konto mit ihrem Vorzeichen', () => {
    const u = tx({ type: 'transfer', account_id: 'spar', to_account_id: 'giro' })
    expect(suche([u], -6075)).toMatchObject([{ art: 'zuviel' }])
    expect(suche([u], 6075)).toEqual([])
  })
  it('meldet nichts ohne Unterschied, außerhalb der Zeit, von anderen Konten oder Gelöschtes', () => {
    expect(suche([tx()], 0)).toEqual([])
    for (const x of [{ booked_on: '2026-10-31' }, { booked_on: '2026-12-01' }, { account_id: 'x' }, { deleted_at: 'x' }, { status: 'planned' }]) {
      expect(suche([tx(x)], 6075)).toEqual([])
    }
  })
})
