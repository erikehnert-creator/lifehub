import { describe, expect, it } from 'vitest'
import {
  ERINNERUNG_STANDARD as R, erinnerungenFuer, jetztFaellig, losfahrenUm, wanduhr, wanduhrBerlin,
} from '../src/core/erinnerungen'

const termin = (x: Record<string, any> = {}): any => ({
  id: 'e1', title: 'Zahnarzt', day: '2026-12-10', start_time: '09:30', end_time: '10:15', all_day: 0,
  location: null, rrule: null, exdates: null, end_day: null, deleted_at: null,
  reminder_minutes: null, reminder_day_before: null, travel_minutes: null, ...x,
})
const aufgabe = (x: Record<string, any> = {}): any => ({
  id: 't1', title: 'Öl bestellen', status: 'open', scheduled_on: null, scheduled_time: null, due_on: null, deleted_at: null, ...x,
})
const von = '2026-12-01', bis = '2026-12-31'
const fuer = (e: any[], t: any[] = [], r = R) => erinnerungenFuer(e, t, r, von, bis)

describe('Termine erinnern zweimal', () => {
  it('am Vortag um 18 Uhr und am Tag eine Stunde vorher, ohne dass etwas eingestellt ist', () => {
    expect(fuer([termin()]).map((x) => [x.art, x.ab])).toEqual([
      ['vortag', '2026-12-09T18:00'], ['tag', '2026-12-10T08:30'],
    ])
  })
  it('zieht die Fahrzeit ab und sagt, wann man los muss', () => {
    const e = termin({ travel_minutes: 40, location: 'Musterstadt' })
    const tag = fuer([e]).find((x) => x.art === 'tag')!
    expect(tag.ab).toBe('2026-12-10T07:50')
    expect(tag.text).toBe('Losfahren um 08:50 · Musterstadt')
    expect(losfahrenUm(e)).toBe('08:50')
  })
  it('behandelt das alte „1 Tag vorher" wie den Standard, nicht als zweite Vortagsmeldung', () => {
    expect(fuer([termin({ reminder_minutes: 1440 })]).map((x) => x.ab)).toEqual(['2026-12-09T18:00', '2026-12-10T08:30'])
  })
  it('lässt sich am Termin abschalten und umstellen', () => {
    expect(fuer([termin({ reminder_minutes: -1, reminder_day_before: 0 })])).toEqual([])
    expect(fuer([termin({ reminder_minutes: 0, reminder_day_before: 0 })])[0].ab).toBe('2026-12-10T09:30')
  })
  it('meldet ganztägige Termine am Vortag und morgens', () => {
    expect(fuer([termin({ all_day: 1, start_time: null })]).map((x) => x.ab)).toEqual(['2026-12-09T18:00', '2026-12-10T07:00'])
  })
  it('rechnet über Mitternacht zurück', () => {
    expect(fuer([termin({ start_time: '00:30' })]).find((x) => x.art === 'tag')!.ab).toBe('2026-12-09T23:30')
    expect(wanduhr('2027-01-01', '00:15', -30)).toBe('2026-12-31T23:45')
  })
  it('meldet jede Wiederholung, mehrtägige Termine aber nur einmal', () => {
    const w = fuer([termin({ rrule: 'FREQ=WEEKLY;BYDAY=TH', day: '2026-12-03' })]).filter((x) => x.art === 'tag')
    expect(w.map((x) => x.ab.slice(0, 10))).toEqual(['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31'])
    expect(fuer([termin({ end_day: '2026-12-13' })]).filter((x) => x.art === 'tag')).toHaveLength(1)
  })
  it('bekommt einen neuen Schlüssel, wenn der Termin verschoben wird', () => {
    const a = fuer([termin()])[0].schluessel
    expect(fuer([termin({ start_time: '11:00' })])[0].schluessel).not.toBe(a)
    expect(fuer([termin({ title: 'Anders' })])[0].schluessel).toBe(a)
  })
  it('schweigt, wenn Mitteilungen aus sind', () => {
    expect(fuer([termin()], [], { ...R, an: false })).toEqual([])
  })
})

describe('Aufgaben', () => {
  it('melden sich zur Uhrzeit, Fristen am Vortag und am Tag', () => {
    const l = fuer([], [aufgabe({ scheduled_on: '2026-12-05', scheduled_time: '17:00' }), aufgabe({ id: 't2', due_on: '2026-12-08' })])
    expect(l.map((x) => [x.art, x.ab])).toEqual([
      ['aufgabe', '2026-12-05T17:00'], ['frist', '2026-12-07T18:00'], ['frist', '2026-12-08T07:00'],
    ])
  })
  it('schweigen, wenn sie erledigt sind', () => {
    expect(fuer([], [aufgabe({ status: 'done', due_on: '2026-12-08' })])).toEqual([])
  })
})

describe('Was jetzt raus muss', () => {
  const l = fuer([termin()])
  const um = (t: string) => jetztFaellig(l, t).map((x) => x.art)
  it('vor der Zeit nichts, danach bis kurz nach Beginn', () => {
    expect(um('2026-12-09T17:59')).toEqual([])
    expect(um('2026-12-09T18:00')).toEqual(['vortag'])
    expect(um('2026-12-10T00:00')).toEqual([])
    expect(um('2026-12-10T08:30')).toEqual(['tag'])
    expect(um('2026-12-10T09:30')).toEqual(['tag'])
    expect(um('2026-12-10T09:41')).toEqual([])
  })
})

describe('Deutsche Uhrzeit auf einem Server in UTC', () => {
  it('Winter, Sommer und Mitternacht', () => {
    expect(wanduhrBerlin(new Date('2026-12-10T07:30:00Z'))).toBe('2026-12-10T08:30')
    expect(wanduhrBerlin(new Date('2026-07-10T06:30:00Z'))).toBe('2026-07-10T08:30')
    expect(wanduhrBerlin(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-01T00:00')
  })
})
