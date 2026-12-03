/**
 * Kontostand stimmt nicht – woran kann es liegen? Erst die Ursache suchen,
 * dann korrigieren: Eine Korrekturbuchung verdeckt den Fehler nur.
 */
import type { Transaction } from './types'
import type { Cents } from './money'
import type { DayString } from './dates'
import { effectOnAccount } from './finance'

export type Ursache = { art: 'zuviel' | 'zahlendreher' | 'richtung'; tx: Transaction; neuerBetrag?: Cents }

/** Alle Beträge, die durch Vertauschen zweier benachbarter Ziffern entstehen. */
function gedreht(c: Cents): Cents[] {
  const z = String(c)
  const out: Cents[] = []
  for (let i = 0; i < z.length - 1; i++) {
    if (z[i] !== z[i + 1] && !(i === 0 && z[1] === '0')) out.push(Number(z.slice(0, i) + z[i + 1] + z[i] + z.slice(i + 2)))
  }
  return out
}

/** Buchungen, die den Unterschied (`diff` = tatsächlich − berechnet) allein erklären würden. */
export function ursachen(txs: Transaction[], accountId: string, diff: Cents, ab: DayString, bis: DayString): Ursache[] {
  if (!diff) return []
  const out: Ursache[] = []
  for (const t of txs) {
    if (t.deleted_at || t.status === 'void' || t.status === 'planned' || t.booked_on < ab || t.booked_on > bis) continue
    const w = effectOnAccount(t, accountId)
    if (!w) continue
    if (w === -diff) { out.push({ art: 'zuviel', tx: t }); continue }
    if (t.type !== 'transfer' && 2 * w === -diff) { out.push({ art: 'richtung', tx: t }); continue }
    const neu = gedreht(t.amount_cents).find((n) => Math.sign(w) * (n - t.amount_cents) === diff)
    if (neu !== undefined) out.push({ art: 'zahlendreher', tx: t, neuerBetrag: neu })
  }
  const rang = { zuviel: 0, zahlendreher: 1, richtung: 2 }
  return out.sort((a, b) => rang[a.art] - rang[b.art] || (a.tx.booked_on < b.tx.booked_on ? 1 : -1))
}
