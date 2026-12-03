/**
 * Buchen, wo gekauft wird – und hinterher klären, was noch fehlt.
 *
 * Läuft in der App UND auf dem Server (planerKern.ts): Der Kurzbefehl am
 * iPhone bekommt dieselbe Kategorie vorgeschlagen wie das Formular.
 */
import type { Transaction, TransactionType } from './types'
import type { Cents } from './money'
import { addDays, diffDays, type DayString } from './dates'

/** Vom Kurzbefehl gebucht und noch nicht bestätigt. Danach steht `auto-ok:` davor. */
export const AUTO = 'auto:'
export const bestaetigt = (ref: string | null) => (ref?.startsWith(AUTO) ? 'auto-ok:' + ref.slice(AUTO.length) : ref)

/** Das erste Wort eines Händlers: „KAUFLAND MUSTERSTADT" und „Kaufland" sind derselbe Laden. */
export function haendlerKern(name: string | null | undefined): string {
  const worte = (name ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
  return worte[0] ?? ''
}

/** Betrag aus dem Kurzbefehl: „5,95 €", „€12.34", 5.95, „-5,95". Immer positiv, sonst null. */
export function betragAusText(x: unknown): Cents | null {
  const roh = String(x ?? '').replace(/[^\d.,]/g, '')
  if (!/\d/.test(roh)) return null
  const i = Math.max(roh.lastIndexOf(','), roh.lastIndexOf('.'))
  // Ein Trennzeichen mit höchstens zwei Ziffern danach trennt die Cent ab.
  const cent = i >= 0 && roh.length - i - 1 <= 2
  const ganz = (cent ? roh.slice(0, i) : roh).replace(/\D/g, '') || '0'
  const rest = cent ? roh.slice(i + 1).padEnd(2, '0') : '00'
  const c = Number(ganz) * 100 + Number(rest)
  return Number.isSafeInteger(c) && c > 0 ? c : null
}

type Vorlage = Pick<Transaction, 'type' | 'merchant' | 'category_id' | 'account_id' | 'booked_on' | 'deleted_at'>

/** Was beim letzten Mal bei diesem Händler galt: häufigste Kategorie, häufigstes Konto. */
export function vorschlagFuer(haendler: string, type: TransactionType, txs: Vorlage[]):
  { category_id: string | null; account_id: string } | null {
  const kern = haendlerKern(haendler)
  if (!kern) return null
  const gleich = txs.filter((t) => !t.deleted_at && t.type === type && haendlerKern(t.merchant) === kern)
  if (!gleich.length) return null
  const meist = <T,>(werte: T[]) => {
    const z = new Map<T, number>()
    for (const w of werte) z.set(w, (z.get(w) ?? 0) + 1)
    return [...z].sort((a, b) => b[1] - a[1])[0]?.[0]
  }
  return {
    category_id: meist(gleich.map((t) => t.category_id).filter((c): c is string => !!c)) ?? null,
    account_id: meist(gleich.map((t) => t.account_id))!,
  }
}

export interface Haeufig { merchant: string; category_id: string | null; account_id: string }

/** Die häufigsten Käufe der letzten 90 Tage, zum Antippen. Abos (immer derselbe Betrag) zählen nicht. */
export function haeufigeKaeufe(txs: Transaction[], heute: DayString, limit = 5): Haeufig[] {
  const ab = addDays(heute, -90)
  const z = new Map<string, { n: number; merchant: string; account_id: string; betraege: Set<Cents> }>()
  for (const t of [...txs].sort((a, b) => (a.booked_on < b.booked_on ? 1 : -1))) {
    if (t.deleted_at || t.type !== 'expense' || t.recurring_id || t.booked_on < ab || t.booked_on > heute) continue
    const kern = haendlerKern(t.merchant)
    if (!kern) continue
    const k = `${kern}|${t.account_id}`
    const da = z.get(k)
    if (da) { da.n++; da.betraege.add(t.amount_cents) }
    else z.set(k, { n: 1, merchant: t.merchant!.trim(), account_id: t.account_id, betraege: new Set([t.amount_cents]) })
  }
  return [...z.values()].filter((h) => h.n > 1 && h.betraege.size > 1).sort((a, b) => b.n - a.n).slice(0, limit)
    .map(({ merchant, account_id }) => ({
      merchant, account_id, category_id: vorschlagFuer(merchant, 'expense', txs)?.category_id ?? null,
    }))
}

export type Luecke = 'bestaetigen' | 'kategorie' | 'wofuer'

/** Was an einer Buchung noch fehlt. Umbuchungen und Korrekturen brauchen nichts. */
export function fehlt(t: Transaction): Luecke[] {
  if (t.deleted_at || t.type === 'transfer' || t.status === 'void' || t.status === 'planned') return []
  if (/^Korrektur /.test(t.description ?? '')) return []
  const out: Luecke[] = []
  if (t.external_ref?.startsWith(AUTO)) out.push('bestaetigen')
  if (!t.category_id) out.push('kategorie')
  if (!t.merchant?.trim() && !t.description?.trim()) out.push('wofuer')
  return out
}

export function zuKlaeren(txs: Transaction[]): Transaction[] {
  return txs.filter((t) => fehlt(t).length > 0).sort((a, b) => (a.booked_on < b.booked_on ? 1 : -1))
}

export const paarSchluessel = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/**
 * Buchungen, die wie ein und derselbe Kauf aussehen: gleiches Konto, gleicher
 * Betrag, höchstens drei Tage auseinander. Der Händler zählt bewusst nicht mit:
 * Dieselbe Tankfüllung stand einmal als Marke, einmal als „Tankstelle" da.
 */
export function doppelte(txs: Transaction[], keineDoppelten: string[], ab: DayString): [Transaction, Transaction][] {
  const gut = new Set(keineDoppelten)
  const gruppen = new Map<string, Transaction[]>()
  for (const t of txs) {
    if (t.deleted_at || t.status === 'void' || t.status === 'planned' || t.booked_on < ab || t.amount_cents < 300) continue
    const k = `${t.account_id}|${t.to_account_id ?? ''}|${t.type}|${t.amount_cents}`
    gruppen.set(k, [...(gruppen.get(k) ?? []), t])
  }
  const out: [Transaction, Transaction][] = []
  for (const g of gruppen.values()) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      if (Math.abs(diffDays(g[i].booked_on, g[j].booked_on)) > 3 || gut.has(paarSchluessel(g[i].id, g[j].id))) continue
      out.push([g[i], g[j]])
    }
  }
  return out.sort((a, b) => (a[0].booked_on < b[0].booked_on ? 1 : -1))
}

/** Wie frisch ein Konto geprüft ist. Nach 35 Tagen ist der nächste Auszug fällig. */
export function pruefStand(letzte: { day: DayString } | null, heute: DayString): { text: string; faellig: boolean } {
  if (!letzte) return { text: 'noch nicht geprüft', faellig: true }
  const tage = diffDays(letzte.day, heute)
  return {
    text: tage <= 0 ? 'heute geprüft' : tage === 1 ? 'gestern geprüft' : `vor ${tage} Tagen geprüft`,
    faellig: tage > 35,
  }
}
