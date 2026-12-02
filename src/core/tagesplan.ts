/**
 * Der Plan eines Tages: alles mit Uhrzeit der Reihe nach, dann die To-dos.
 *
 * „Heute", Plan → Tag, die Wochenansicht und das iPhone-Widget zeigen genau
 * dieses Ergebnis. Welche Aufgaben an einem Tag stehen, entscheidet weiterhin
 * `tasksForDay()`, welche Termine `termineAmTag()` – hier wird nur geordnet.
 *
 * Läuft auch auf dem Server; nach Änderungen `node scripts/build-planer.mjs`.
 */
import type { CalendarEvent, DayAssignment, DayType, Task, TimeBlock } from './types'
import { type DayString, addDays, endOfWeek, timeToMinutes, todayString } from './dates'
import { effectiveShowFrom, isOverdue, tasksForDay, verdeckteVorlagenAufgaben } from './planner'
import { termineAmTag, vorkommenIn, type Vorkommen } from './termine'

export interface PlanEintrag {
  art: 'schicht' | 'termin' | 'block' | 'aufgabe'
  id: string
  titel: string
  /** null = ganztägig */
  von: string | null
  bis: string | null
  ort: string | null
  farbe: string | null
  event?: CalendarEvent
  task?: Task
}

export interface Tagesplan {
  day: DayString
  tagesart: DayType | null
  /** Ganztägiges zuerst, dann nach Uhrzeit. */
  zeitplan: PlanEintrag[]
  /** Offene Aufgaben ohne Uhrzeit. */
  offen: Task[]
  erledigt: Task[]
  /** Alle Aufgaben des Tages, auch die mit Uhrzeit. */
  gesamt: number
}

export interface PlanDaten {
  tasks: Task[]
  events: CalendarEvent[]
  timeBlocks: TimeBlock[]
  dayAssignments: DayAssignment[]
  dayTypes: DayType[]
}

export function tagesplan(d: PlanDaten, day: DayString, today: DayString = todayString()): Tagesplan {
  const zuordnung = d.dayAssignments.find((a) => !a.deleted_at && a.day === day) ?? null
  const tagesart = zuordnung ? d.dayTypes.find((t) => t.id === zuordnung.day_type_id) ?? null : null
  const zeitplan: PlanEintrag[] = []

  if (tagesart && (tagesart.kind === 'work' || tagesart.kind === 'school')) {
    const von = zuordnung!.start_override ?? tagesart.default_start
    const bis = zuordnung!.end_override ?? tagesart.default_end
    if (von && bis) {
      zeitplan.push({ art: 'schicht', id: `schicht-${day}`, titel: tagesart.name, von, bis, ort: null, farbe: tagesart.color })
    }
  }
  for (const v of termineAmTag(d.events, day)) {
    const e = v.event
    const uhr = !e.all_day && !!e.start_time && !(v.teil && v.teil.nr > 1)
    zeitplan.push({
      art: 'termin', id: e.id, titel: e.title, von: uhr ? e.start_time : null,
      bis: uhr && !v.teil ? e.end_time : null, ort: e.location, farbe: e.color, event: e,
    })
  }
  for (const b of d.timeBlocks) {
    if (b.deleted_at || b.day !== day) continue
    zeitplan.push({ art: 'block', id: b.id, titel: b.title, von: b.start_time, bis: b.end_time, ort: null, farbe: b.color })
  }

  const aufgaben = tasksForDay(d.tasks, day, today)
  const offen: Task[] = []
  const erledigt: Task[] = []
  for (const t of aufgaben) {
    if (t.status === 'done') { erledigt.push(t); continue }
    // Die Uhrzeit gilt nur an dem Tag, für den sie eingetragen wurde. Eine
    // liegengebliebene Aufgabe von gestern 8 Uhr steht heute ohne Uhrzeit da.
    if (t.scheduled_time && t.scheduled_on === day) {
      zeitplan.push({
        art: 'aufgabe', id: t.id, titel: t.title, von: t.scheduled_time,
        bis: null, ort: null, farbe: null, task: t,
      })
    } else offen.push(t)
  }

  const rang = (p: PlanEintrag) => (p.von === null ? -1 : timeToMinutes(p.von))
  zeitplan.sort((a, b) => rang(a) - rang(b) || a.titel.localeCompare(b.titel, 'de'))
  return { day, tagesart, zeitplan, offen, erledigt, gesamt: aufgaben.length }
}

/** Offene Aufgaben des Tages – für den Zähler am App-Symbol und den Fortschritt. */
export function offeneAnzahl(p: Tagesplan): number {
  return p.gesamt - p.erledigt.length
}

/** Die nächsten Termine nach heute; mehrtägige nur an ihrem ersten Tag. */
export function demnaechst(events: CalendarEvent[], today: DayString, tage = 14): Vorkommen[] {
  return vorkommenIn(events, addDays(today, 1), addDays(today, tage)).filter((v) => !v.teil || v.teil.nr === 1)
}

/* ------------------------------------------------------ Aufgaben nach Lage */

export interface AufgabenGruppe {
  key: 'ueberfaellig' | 'heute' | 'morgen' | 'woche' | 'spaeter' | 'frist' | 'ohne'
  label: string
  items: Task[]
}

export interface WiederkehrendeAufgabe { task: Task; weitere: number }

/**
 * Alle offenen Aufgaben, jede genau einmal.
 *
 * Aufgaben aus Vorlagen liegen vier Wochen im Voraus bereit. Ausgeschrieben
 * wären das bei einer täglichen Vorlage 28 gleiche Zeilen, unter denen die
 * echten Einzelaufgaben verschwinden. Künftige Wiederholungen stehen deshalb
 * getrennt, je Vorlage eine Zeile mit dem nächsten Tag.
 */
export function aufgabenGruppen(tasks: Task[], today: DayString = todayString()): {
  gruppen: AufgabenGruppe[]; wiederkehrend: WiederkehrendeAufgabe[]
} {
  const verdeckt = verdeckteVorlagenAufgaben(tasks, today)
  const g: Record<AufgabenGruppe['key'], Task[]> = {
    ueberfaellig: [], heute: [], morgen: [], woche: [], spaeter: [], frist: [], ohne: [],
  }
  const serien = new Map<string, Task[]>()
  const morgen = addDays(today, 1)
  const wochenende = endOfWeek(today)

  for (const t of tasks) {
    if (t.deleted_at || t.status === 'done' || t.status === 'cancelled' || verdeckt.has(t.id)) continue
    const tag = t.scheduled_on
    if (t.template_id && tag && tag > today) {
      const liste = serien.get(t.template_id)
      if (liste) liste.push(t)
      else serien.set(t.template_id, [t])
      continue
    }
    const laeuft = !!tag && tag <= today && today <= (t.scheduled_end_on ?? tag)
    if (laeuft && !(t.due_on && t.due_on < today)) g.heute.push(t)
    else if (isOverdue(t, today)) g.ueberfaellig.push(t)
    else if (tag && tag <= today) g.heute.push(t)
    else if (tag === morgen) g.morgen.push(t)
    else if (tag) (tag <= wochenende ? g.woche : g.spaeter).push(t)
    else if (t.due_on) {
      const ab = effectiveShowFrom(t)
      if (ab === null || ab <= today) g.heute.push(t)
      else g.frist.push(t)
    } else g.ohne.push(t)
  }

  const nachTag = (a: Task, b: Task) => {
    const x = `${a.scheduled_on ?? a.due_on ?? '9999'}${a.scheduled_time ?? '99:99'}`
    const y = `${b.scheduled_on ?? b.due_on ?? '9999'}${b.scheduled_time ?? '99:99'}`
    return x < y ? -1 : x > y ? 1 : b.priority - a.priority
  }
  const label: Record<AufgabenGruppe['key'], string> = {
    ueberfaellig: 'Überfällig', heute: 'Heute', morgen: 'Morgen', woche: 'Diese Woche',
    spaeter: 'Später', frist: 'Mit Frist', ohne: 'Noch ohne Tag',
  }
  const gruppen = (Object.keys(g) as AufgabenGruppe['key'][])
    .map((key) => ({ key, label: label[key], items: g[key].sort(nachTag) }))
    .filter((x) => x.items.length > 0)
  const wiederkehrend = [...serien.values()]
    .map((l) => { l.sort(nachTag); return { task: l[0], weitere: l.length - 1 } })
    .sort((a, b) => nachTag(a.task, b.task))
  return { gruppen, wiederkehrend }
}

/* ------------------------------------------------- Anlegen und verschieben */

/**
 * Aus „17:30 Einkaufen" oder „Einkaufen um 17 Uhr" Titel und Uhrzeit machen.
 * Was keine klare Uhrzeit ist („3 Teile drucken"), bleibt Titel.
 */
export function leseSchnelltext(text: string): { title: string; time: string | null } {
  const roh = text.trim().replace(/\s+/g, ' ')
  const treffer = /^(\d{1,2})[:.](\d{2})(?: Uhr)? (.+)$/i.exec(roh)
    ?? /^(\d{1,2})() Uhr (.+)$/i.exec(roh)
  const hinten = treffer ? null : /^(.+?) um (\d{1,2})(?:[:.](\d{2}))?(?: Uhr)?$/i.exec(roh)
  const [h, m, title] = treffer ? [treffer[1], treffer[2], treffer[3]]
    : hinten ? [hinten[2], hinten[3], hinten[1]] : ['', '', roh]
  const std = Number(h), min = Number(m || 0)
  if (h === '' || std > 23 || min > 59) return { title: roh, time: null }
  return { title, time: `${String(std).padStart(2, '0')}:${String(min).padStart(2, '0')}` }
}

/** Eine neue Aufgabe mit allen Feldern, die die Tabelle erwartet. */
export function neueAufgabe(
  a: { title: string; day: DayString | null; time?: string | null }, today: DayString = todayString(),
): Record<string, any> {
  return {
    title: a.title, description: null, note: null, status: 'open',
    bucket: !a.day ? 'inbox' : a.day === today ? 'today' : 'scheduled',
    scheduled_on: a.day, scheduled_time: a.day ? a.time ?? null : null, scheduled_end_on: null,
    due_on: null, due_time: null, show_from: null, pinned_day: 0, carried_count: 0, carried_from: null,
    duration_minutes: null, priority: 2, category: null, project_id: null, parent_task_id: null, recurring_id: null,
    completed_at: null, energy: null, sort_order: 0, progress_total: null, progress_done: null,
  }
}

/**
 * Eine Aufgabe auf einen anderen Tag legen (`null` = ohne Tag).
 *
 * Eine Aufgabe aus einer Vorlage wird dabei als „geschoben" vermerkt. Ohne
 * diesen Vermerk hält die Automatik sie für falsch einsortiert und löscht sie
 * (`geschuetzt` in core/automation.ts). Ohne Tag geht bei ihr nicht.
 */
export function verschiebePatch(t: Task, day: DayString | null, today: DayString = todayString()): Record<string, any> {
  if (!day) return { scheduled_on: null, scheduled_end_on: null, scheduled_time: null, pinned_day: 0, bucket: 'inbox' }
  return {
    scheduled_on: day, scheduled_end_on: null, bucket: day === today ? 'today' : 'scheduled',
    ...(t.template_id && t.scheduled_on !== day
      ? { carried_count: (t.carried_count ?? 0) + 1, carried_from: t.carried_from ?? t.scheduled_on } : {}),
  }
}
