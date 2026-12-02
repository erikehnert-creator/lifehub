import { describe, expect, it } from 'vitest'
import { aufgabenGruppen, demnaechst, leseSchnelltext, offeneAnzahl, tagesplan, verschiebePatch } from '../src/core/tagesplan'
import { reconcileTemplateTasks, templateTaskId } from '../src/core/automation'
import { belegteMinuten, computeCapacity, freeSlots } from '../src/core/planner'

const HEUTE = '2026-12-02' // Mittwoch
const t = (x: Record<string, any>): any => ({
  title: x.id, status: 'open', bucket: 'scheduled', scheduled_on: null, scheduled_time: null, scheduled_end_on: null,
  due_on: null, show_from: null, pinned_day: 0, carried_count: 0, priority: 2, duration_minutes: null,
  template_id: null, deleted_at: null, created_at: '2026-11-01T00:00:00Z', ...x,
})
const e = (x: Record<string, any>): any => ({
  title: x.id, day: HEUTE, end_day: null, start_time: null, end_time: null, all_day: 0, rrule: null, exdates: null,
  location: null, color: null, deleted_at: null, ...x,
})
const spaet: any = { id: 'S', name: 'Spätschicht', kind: 'work', default_start: '13:30', default_end: '22:00', color: null }
const daten = (x: Record<string, any> = {}): any => ({
  tasks: [], events: [], timeBlocks: [], dayAssignments: [{ day: HEUTE, day_type_id: 'S', deleted_at: null }], dayTypes: [spaet], ...x,
})

describe('Tagesplan', () => {
  it('ordnet Schicht, Termine und Aufgaben mit Uhrzeit in eine Reihe', () => {
    const p = tagesplan(daten({
      events: [e({ id: 'arzt', start_time: '09:30', end_time: '10:00' }), e({ id: 'geburtstag', all_day: 1 })],
      tasks: [t({ id: 'einkauf', scheduled_on: HEUTE, scheduled_time: '11:00' }), t({ id: 'zimmer', scheduled_on: HEUTE }),
        t({ id: 'fertig', scheduled_on: HEUTE, scheduled_time: '08:00', status: 'done' })],
    }), HEUTE, HEUTE)
    expect(p.zeitplan.map((x) => x.titel)).toEqual(['geburtstag', 'arzt', 'einkauf', 'Spätschicht'])
    expect(p.offen.map((x) => x.id)).toEqual(['zimmer'])
    expect(p.erledigt.map((x) => x.id)).toEqual(['fertig'])
    expect(offeneAnzahl(p)).toBe(2)
  })
  it('zeigt Liegengebliebenes ohne die alte Uhrzeit', () => {
    const p = tagesplan(daten({ tasks: [t({ id: 'alt', scheduled_on: '2026-12-01', scheduled_time: '08:00' })] }), HEUTE, HEUTE)
    expect(p.offen.map((x) => x.id)).toEqual(['alt'])
    expect(p.zeitplan.map((x) => x.art)).toEqual(['schicht'])
  })
  it('kennt die nächsten Termine, mehrtägige nur einmal', () => {
    const l = demnaechst([e({ id: 'heute' }), e({ id: 'fahrt', day: '2026-12-04', end_day: '2026-12-06' }), e({ id: 'weit', day: '2027-01-20' })], HEUTE)
    expect(l.map((v) => v.event.id)).toEqual(['fahrt'])
  })
})

describe('Aufgaben nach Lage', () => {
  it('jede offene Aufgabe steht genau einmal da', () => {
    const tasks = [
      t({ id: 'ueber', scheduled_on: '2026-11-30', pinned_day: 1 }), t({ id: 'heute', scheduled_on: HEUTE }),
      t({ id: 'mehrtaegig', scheduled_on: '2026-12-01', scheduled_end_on: '2026-12-03' }),
      t({ id: 'morgen', scheduled_on: '2026-12-03' }), t({ id: 'woche', scheduled_on: '2026-12-06' }),
      t({ id: 'spaeter', scheduled_on: '2026-12-07' }), t({ id: 'frist', due_on: '2027-06-01' }),
      t({ id: 'fristjetzt', due_on: '2026-12-04' }), t({ id: 'ohne' }), t({ id: 'fertig', status: 'done' }),
    ]
    const { gruppen } = aufgabenGruppen(tasks, HEUTE)
    expect(Object.fromEntries(gruppen.map((g) => [g.key, g.items.map((x) => x.id)]))).toEqual({
      ueberfaellig: ['ueber'], heute: ['mehrtaegig', 'heute', 'fristjetzt'], morgen: ['morgen'], woche: ['woche'],
      spaeter: ['spaeter'], frist: ['frist'], ohne: ['ohne'],
    })
  })
  it('fasst künftige Wiederholungen je Vorlage zu einer Zeile zusammen', () => {
    const dehnen = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d) => t({ id: d, template_id: 'v', scheduled_on: d }))
    const r = aufgabenGruppen(dehnen, HEUTE)
    expect(r.gruppen.map((g) => [g.key, g.items.length])).toEqual([['heute', 1]])
    expect(r.wiederkehrend.map((w) => [w.task.id, w.weitere])).toEqual([['2026-12-03', 2]])
  })
})

describe('Über Mitternacht', () => {
  it('Nachtschicht und Termine bis 00:00 belegen Zeit', () => {
    expect(belegteMinuten('22:00', '06:00')).toBe(120)
    expect(belegteMinuten('15:00', '00:00')).toBe(540)
    const nacht: any = { kind: 'work', default_start: '22:00', default_end: '06:00' }
    const k = computeCapacity(HEUTE, null, nacht, [], [], [e({ id: 'feier', start_time: '15:00', end_time: '00:00' })], 8)
    expect(k.plannedMinutes).toBe(660)
    expect(freeSlots(HEUTE, [{ start: '22:00', end: '06:00' }])).toEqual([{ start: '08:00', end: '22:00', minutes: 840 }])
  })
  it('gleicher Anfang und gleiches Ende belegt nichts', () => {
    expect(freeSlots(HEUTE, [{ start: '10:00', end: '10:00' }])).toHaveLength(1)
  })
})

describe('Schnell eintragen', () => {
  it('erkennt Uhrzeiten und lässt Zahlen im Titel stehen', () => {
    expect(leseSchnelltext('17:30 Einkaufen')).toEqual({ title: 'Einkaufen', time: '17:30' })
    expect(leseSchnelltext('8 Uhr Auto waschen')).toEqual({ title: 'Auto waschen', time: '08:00' })
    expect(leseSchnelltext('Oma anrufen um 18 Uhr')).toEqual({ title: 'Oma anrufen', time: '18:00' })
    expect(leseSchnelltext('3 Teile drucken')).toEqual({ title: '3 Teile drucken', time: null })
    expect(leseSchnelltext('25:00 Unsinn')).toEqual({ title: '25:00 Unsinn', time: null })
  })
})

describe('Verschieben', () => {
  it('eine verschobene Vorlagenaufgabe wird von der Automatik nicht mehr gelöscht', () => {
    const tpl: any = { id: 'v', title: 'Zimmer putzen', weekday: 3, day_type_id: null, interval_weeks: 1, anchor_date: HEUTE, is_active: 1, priority: 2, duration_minutes: null, description: null, scheduled_time: null, deleted_at: null }
    const id = templateTaskId('v', HEUTE)
    const alt = t({ id, title: 'Zimmer putzen', template_id: 'v', scheduled_on: HEUTE })
    const lauf = (x: any) => reconcileTemplateTasks({ templates: [tpl], assignments: [], tasks: [x], today: HEUTE, horizonDays: 5, exists: (i) => i === id })
    const ohneVermerk = lauf({ ...alt, scheduled_on: '2026-12-04' })
    expect(ohneVermerk.entfernen).toHaveLength(1) // so war es vorher
    const neu = lauf({ ...alt, ...verschiebePatch(alt, '2026-12-04', HEUTE) })
    expect(neu.entfernen).toEqual([])
    expect(neu.anlegen).toEqual([])
  })
  it('ohne Tag landet sie wieder im Eingang', () => {
    expect(verschiebePatch(t({ id: 'a', scheduled_on: HEUTE }), null)).toMatchObject({ scheduled_on: null, bucket: 'inbox' })
  })
})
