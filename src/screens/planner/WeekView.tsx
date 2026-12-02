/**
 * PLAN · WOCHE – sieben Tage. Was an einem Tag steht, entscheidet
 * `tagesplan()` – dieselbe Rechnung wie auf „Heute" und in der Tagesansicht.
 */
import { useMemo, useState } from 'react'
import { Icon } from '../../ui/icons'
import { SchnellZeile, VerschiebenDialog } from '../../ui/tagesplan'
import { useData, useMutations } from '../../state/store'
import {
  todayString, formatDay, formatDuration, addDays, startOfWeek, endOfWeek, weekdayLong, isoWeekNumber, daysInRange,
} from '../../core/dates'
import { toggleTaskPatch } from '../../core/planner'
import { tagesplan } from '../../core/tagesplan'
import type { CalendarEvent, Task } from '../../core/types'
import { EventEditor, TaskEditor } from './TaskEditor'

export function WeekView({ navigate }: { navigate: (r: string) => void }) {
  const data = useData()
  const m = useMutations()
  const [anchor, setAnchor] = useState(todayString())
  const [editing, setEditing] = useState<Task | null>(null)
  const [editEvent, setEditEvent] = useState<CalendarEvent | null>(null)
  const [verschieben, setVerschieben] = useState<Task | null>(null)
  const [neuAm, setNeuAm] = useState<string | null>(null)
  const [vergangene, setVergangene] = useState(false)
  const start = startOfWeek(anchor)
  const heute = todayString()
  const plaene = useMemo(
    () => daysInRange(start, endOfWeek(start)).map((d) => tagesplan(data, d, heute)),
    [data.tasks, data.events, data.timeBlocks, data.dayAssignments, data.dayTypes, start, heute],
  )

  const dieseWoche = start === startOfWeek(heute)
  const sichtbar = dieseWoche && !vergangene ? plaene.filter((p) => p.day >= heute) : plaene
  const versteckt = plaene.length - sichtbar.length

  const aufgabe = (t: Task, zeit?: string | null) => (
    <div key={t.id} className={`woche-zeile${t.status === 'done' ? ' done' : ''}`}>
      <button className={`checkbox ${t.status === 'done' ? 'checked' : ''}`} aria-label={`${t.title} erledigt`}
        onClick={() => m.patch('tasks', t.id, toggleTaskPatch(t))}>✓</button>
      {zeit && <span className="woche-zeit">{zeit}</span>}
      <button className="woche-titel" onClick={() => setEditing(t)}>{t.title}</button>
      {t.status !== 'done' && (
        <button className="btn btn-sm btn-ghost" onClick={() => setVerschieben(t)} aria-label={`${t.title} verschieben`}>
          <Icon name="kalender" size={15} />
        </button>
      )}
    </div>
  )

  return (
    <>
      <div className="row mb16">
        <button className="btn btn-sm" onClick={() => setAnchor(addDays(anchor, -7))} aria-label="Vorwoche"><Icon name="zurueck" size={16} /></button>
        <strong className="tag-leiste-titel">KW {isoWeekNumber(start)} · {formatDay(start, 'short')}–{formatDay(addDays(start, 6), 'short')}</strong>
        <button className="btn btn-sm" onClick={() => setAnchor(addDays(anchor, 7))} aria-label="Folgewoche"><Icon name="pfeil-rechts" size={16} /></button>
        {!dieseWoche && <button className="btn btn-sm btn-primary" onClick={() => setAnchor(heute)}>Diese Woche</button>}
      </div>
      {/* In der laufenden Woche zählt, was noch kommt. */}
      {versteckt > 0 && (
        <button className="btn btn-sm mb16" onClick={() => setVergangene(true)}>
          {versteckt === 1 ? 'Den vergangenen Tag zeigen' : `Die ${versteckt} vergangenen Tage zeigen`}
        </button>
      )}
      <div className="woche-raster">
        {sichtbar.map((p) => {
          const holiday = data.holidays.find((h: any) => !h.deleted_at && h.day === p.day)
          const offen = [...p.offen, ...p.zeitplan.flatMap((e) => (e.task ? [e.task] : []))]
          const dauer = offen.reduce((s, t) => s + (t.duration_minutes ?? 0), 0)
          const schicht = p.zeitplan.find((e) => e.art === 'schicht')
          return (
            <section key={p.day} className={`woche-tag${p.day === heute ? ' heute' : ''}${p.day < heute ? ' vorbei' : ''}`}
              aria-label={formatDay(p.day, 'long')}>
              <div className="woche-kopf">
                <button onClick={() => navigate(`#/plan?tag=${p.day}`)} title="Tag öffnen">
                  <strong>{weekdayLong(p.day)}</strong> <span className="muted">{formatDay(p.day, 'short')}</span>
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setNeuAm(neuAm === p.day ? null : p.day)}
                  aria-label={`Aufgabe am ${formatDay(p.day, 'short')} eintragen`} aria-expanded={neuAm === p.day}>
                  <Icon name="plus" size={16} />
                </button>
              </div>
              {(p.tagesart || holiday || dauer > 0) && (
                <div className="woche-sub">
                  {p.tagesart && (
                    <span className="pill" style={p.tagesart.color ? { background: p.tagesart.color, color: '#fff' } : undefined}>{p.tagesart.name}</span>
                  )}
                  {schicht && <span className="muted">{schicht.von}–{schicht.bis}</span>}
                  {holiday && <span className="pill good">{holiday.name}</span>}
                  {dauer > 0 && <span className="muted">{formatDuration(dauer)} Aufgaben</span>}
                </div>
              )}
              {p.zeitplan.filter((e) => e.art !== 'schicht').map((e) => (e.task ? aufgabe(e.task, e.von) : (
                <div key={e.id} className="woche-zeile">
                  <span className="dot" style={{ background: e.farbe ?? 'var(--bereich-plan)' }} />
                  <span className="woche-zeit">{e.von ?? 'ganztags'}</span>
                  {e.event
                    ? <button className="woche-titel termin" onClick={() => setEditEvent(e.event!)}>{e.titel}</button>
                    : <span className="woche-titel">{e.titel}</span>}
                </div>
              )))}
              {p.offen.map((t) => aufgabe(t))}
              {p.erledigt.map((t) => aufgabe(t))}
              {p.gesamt === 0 && p.zeitplan.every((e) => e.art === 'schicht') && <div className="small muted">nichts geplant</div>}
              {neuAm === p.day && <SchnellZeile day={p.day} />}
            </section>
          )
        })}
      </div>
      {editing && <TaskEditor task={editing} onClose={() => setEditing(null)} />}
      {editEvent && <EventEditor event={editEvent} onClose={() => setEditEvent(null)} />}
      {verschieben && <VerschiebenDialog task={verschieben} onClose={() => setVerschieben(null)} />}
    </>
  )
}
