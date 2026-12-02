/**
 * Wann meldet sich ein Termin?
 *
 * Jeder Termin erinnert zweimal: am Vortag abends und am Tag selbst so früh,
 * dass man ihn noch erreicht. Das ist der Standard, ohne dass man etwas
 * einstellen muss. Am Termin lässt sich beides abschalten oder ändern.
 *
 * Gerechnet wird nur mit Wanduhrzeit als Text ('2026-12-03T08:30'), nie mit
 * Zeitpunkten. Der Server läuft in UTC, das Handy in Berlin – mit Text kommt
 * auf beiden Seiten dasselbe heraus, auch in der Nacht der Zeitumstellung.
 *
 * Diese Datei läuft in der App UND auf dem Server (gebündelt über
 * planerKern.ts nach supabase/functions/planer/kern.generated.ts). Nach jeder
 * Änderung: `node scripts/build-planer.mjs`.
 */
import type { CalendarEvent, Task } from './types'
import { type DayString, addDays, formatDay, minutesToTime, timeToMinutes, weekdayLong } from './dates'
import { vorkommenIn } from './termine'

export interface ErinnerungsRegeln {
  an: boolean
  /** Uhrzeit der Erinnerung am Vortag. */
  vortagZeit: string
  /** Minuten vor dem Termin – bzw. vor dem Losfahren, wenn eine Fahrzeit eingetragen ist. */
  vorlauf: number
  /** Uhrzeit der Erinnerung am Tag selbst, wenn ein Termin keine Uhrzeit hat. */
  ganztagsZeit: string
  /** Aufgaben mit Uhrzeit und Fristen melden. */
  aufgaben: boolean
}

export const ERINNERUNG_STANDARD: ErinnerungsRegeln = {
  an: true, vortagZeit: '18:00', vorlauf: 60, ganztagsZeit: '07:00', aufgaben: true,
}

export type ErinnerungsArt = 'vortag' | 'tag' | 'aufgabe' | 'frist'

export interface Erinnerung {
  /** Gleich heißt: schon verschickt. Verschiebt sich der Termin, ändert sich auch der Schlüssel. */
  schluessel: string
  art: ErinnerungsArt
  titel: string
  text: string
  /** Ab wann sie raus darf, 'YYYY-MM-DDTHH:MM'. */
  ab: string
  /** Danach wäre sie sinnlos und entfällt. */
  bis: string
  /** Wohin ein Tippen führt. */
  ziel: string
}

/** Wanduhrzeit verschieben: 00:30 minus 60 Minuten ist 23:30 am Vortag. */
export function wanduhr(day: DayString, time: string, plusMinuten = 0): string {
  const gesamt = timeToMinutes(time) + plusMinuten
  const tage = Math.floor(gesamt / 1440)
  return `${tage === 0 ? day : addDays(day, tage)}T${minutesToTime(gesamt)}`
}

type TerminFelder = Pick<CalendarEvent, 'reminder_minutes' | 'reminder_day_before' | 'travel_minutes'>

/**
 * Was für diesen Termin gilt.
 *
 * `reminder_minutes`: leer = Standard, -1 = keine, sonst Minuten vorher.
 * 1440 („1 Tag vorher") stammt aus der Zeit, als es nur EINE Erinnerung gab.
 * Den Vortag gibt es jetzt immer, deshalb zählt der Wert am Tag als Standard.
 */
export function terminRegel(e: TerminFelder, r: ErinnerungsRegeln): {
  vortag: boolean; vorlauf: number | null; fahrt: number
} {
  const rm = e.reminder_minutes
  return {
    vortag: e.reminder_day_before !== 0,
    vorlauf: rm === null || rm === undefined || rm >= 1440 ? r.vorlauf : rm < 0 ? null : rm,
    fahrt: Math.max(0, e.travel_minutes ?? 0),
  }
}

/** Wann man spätestens los muss – nur mit Fahrzeit. */
export function losfahrenUm(e: Pick<CalendarEvent, 'start_time' | 'travel_minutes'>): string | null {
  if (!e.start_time || !e.travel_minutes) return null
  return minutesToTime(timeToMinutes(e.start_time) - e.travel_minutes)
}

/** Alle Erinnerungen, die zu Terminen und Aufgaben der Tage `von` bis `bis` gehören. */
export function erinnerungenFuer(
  events: CalendarEvent[], tasks: Task[], r: ErinnerungsRegeln, von: DayString, bis: DayString,
): Erinnerung[] {
  if (!r.an) return []
  const out: Erinnerung[] = []
  const ziel = (tag: string) => `#/plan?tag=${tag}`

  for (const v of vorkommenIn(events, von, bis)) {
    if (v.teil && v.teil.nr > 1) continue // mehrtägig: nur der erste Tag zählt
    const e = v.event
    const uhr = !e.all_day && e.start_time ? e.start_time : null
    const regel = terminRegel(e, r)
    const los = losfahrenUm(e)
    const ort = e.location ? ` · ${e.location}` : ''
    const losText = los ? ` · losfahren um ${los}` : ''
    const kennung = `${e.id}|${v.day}|${uhr ?? 'ganztags'}`

    if (regel.vortag) {
      const gestern = addDays(v.day, -1)
      out.push({
        schluessel: `vortag|${kennung}`, art: 'vortag',
        titel: `Morgen: ${e.title}`,
        text: `${weekdayLong(v.day)}, ${formatDay(v.day, 'short')} ${uhr ? `um ${uhr}` : 'ganztägig'}${ort}${losText}`,
        ab: `${gestern}T${r.vortagZeit}`,
        // Nach Mitternacht wäre „Morgen" falsch.
        bis: `${gestern}T23:59`,
        ziel: ziel(v.day),
      })
    }
    if (regel.vorlauf === null) continue
    if (!uhr) {
      out.push({
        schluessel: `tag|${kennung}`, art: 'tag',
        titel: `Heute: ${e.title}`, text: `ganztägig${ort}`,
        ab: `${v.day}T${r.ganztagsZeit}`, bis: `${v.day}T20:00`, ziel: ziel(v.day),
      })
    } else {
      out.push({
        schluessel: `tag|${kennung}`, art: 'tag',
        titel: `${uhr} ${e.title}`,
        text: los ? `Losfahren um ${los}${ort}` : `Beginnt um ${uhr}${ort}`,
        ab: wanduhr(v.day, uhr, -(regel.fahrt + regel.vorlauf)),
        // „Zur Startzeit" braucht ein paar Minuten Spielraum, sonst fällt sie
        // zwischen zwei Serverläufen durch.
        bis: wanduhr(v.day, uhr, 10), ziel: ziel(v.day),
      })
    }
  }

  if (r.aufgaben) {
    for (const t of tasks) {
      if (t.deleted_at || t.status === 'done' || t.status === 'cancelled') continue
      if (t.scheduled_on && t.scheduled_time && t.scheduled_on >= von && t.scheduled_on <= bis) {
        out.push({
          schluessel: `aufgabe|${t.id}|${t.scheduled_on}|${t.scheduled_time}`, art: 'aufgabe',
          titel: t.title, text: `Jetzt geplant (${t.scheduled_time})`,
          ab: wanduhr(t.scheduled_on, t.scheduled_time),
          bis: wanduhr(t.scheduled_on, t.scheduled_time, 60), ziel: ziel(t.scheduled_on),
        })
      }
      if (t.due_on && t.due_on >= von && t.due_on <= bis) {
        const gestern = addDays(t.due_on, -1)
        out.push({
          schluessel: `frist|${t.id}|${t.due_on}|vortag`, art: 'frist',
          titel: `Morgen fällig: ${t.title}`, text: `Frist: ${weekdayLong(t.due_on)}, ${formatDay(t.due_on, 'short')}`,
          ab: `${gestern}T${r.vortagZeit}`, bis: `${gestern}T23:59`, ziel: ziel(t.due_on),
        })
        out.push({
          schluessel: `frist|${t.id}|${t.due_on}|tag`, art: 'frist',
          titel: `Heute fällig: ${t.title}`, text: 'Die Frist läuft heute ab.',
          ab: `${t.due_on}T${r.ganztagsZeit}`, bis: `${t.due_on}T20:00`, ziel: ziel(t.due_on),
        })
      }
    }
  }
  return out.sort((a, b) => (a.ab < b.ab ? -1 : a.ab > b.ab ? 1 : 0))
}

/** Was jetzt raus muss. `jetzt` als Wanduhrzeit in Deutschland. */
export function jetztFaellig(liste: Erinnerung[], jetzt: string): Erinnerung[] {
  return liste.filter((e) => e.ab <= jetzt && jetzt <= e.bis)
}

/** Ein Zeitpunkt als Wanduhrzeit in Deutschland. */
export function wanduhrBerlin(d: Date): string {
  const t: Record<string, string> = {}
  for (const p of new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)) t[p.type] = p.value
  return `${t.year}-${t.month}-${t.day}T${t.hour}:${t.minute}`
}
