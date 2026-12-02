/**
 * PLAN · TAG – Wochenleiste, Tagesplan, freie Zeit und was noch einzuplanen ist.
 */
import { useMemo, useState } from 'react'
import { Card } from '../../ui/components'
import { Icon } from '../../ui/icons'
import { TagesplanKarte } from '../../ui/tagesplan'
import { useData, useMutations } from '../../state/store'
import { todayString, formatDay, formatDuration, addDays, daysInRange, startOfWeek, endOfWeek, weekdayLong, weekdayShort } from '../../core/dates'
import { computeCapacity, freeSlots, wakingWindow } from '../../core/planner'
import { aufgabenGruppen, tagesplan, verschiebePatch } from '../../core/tagesplan'
import { TaskEditor } from './TaskEditor'
import type { Task } from '../../core/types'

export function DayView({ startTag }: { startTag?: string }) {
  const data = useData()
  const heute = todayString()
  const [day, setDay] = useState(/^\d{4}-\d{2}-\d{2}$/.test(startTag ?? '') ? startTag! : heute)

  const assignment = data.dayAssignments.find((a) => !a.deleted_at && a.day === day) ?? null
  const dayType = assignment ? data.dayTypes.find((t) => t.id === assignment.day_type_id) ?? null : null
  const plan = useMemo(() => tagesplan(data, day, heute),
    [data.tasks, data.events, data.timeBlocks, data.dayAssignments, data.dayTypes, day, heute])
  const capacity = useMemo(
    () => computeCapacity(day, assignment, dayType, data.timeBlocks, data.tasks, data.events, data.settings.sleep_hours ?? 8),
    [day, assignment, dayType, data.timeBlocks, data.tasks, data.events, data.settings],
  )
  const slots = freeSlots(
    day,
    plan.zeitplan.filter((e) => e.von && e.bis).map((e) => ({ start: e.von!, end: e.bis! })),
    wakingWindow(data.settings.sleep_hours ?? 8),
  ).filter((s) => s.minutes >= 30)

  return (
    <>
      <div className="row mb16 tag-leiste">
        <button className="btn btn-sm" onClick={() => setDay(addDays(day, -1))} aria-label="Vortag"><Icon name="zurueck" size={16} /></button>
        <strong className="tag-leiste-titel">{weekdayLong(day)}, {formatDay(day)}</strong>
        <button className="btn btn-sm" onClick={() => setDay(addDays(day, 1))} aria-label="Folgetag"><Icon name="pfeil-rechts" size={16} /></button>
        {day !== heute && <button className="btn btn-sm btn-primary" onClick={() => setDay(heute)}>Heute</button>}
        <span className="tag-leiste-art"><DayTypePicker day={day} /></span>
      </div>
      <WochenLeiste day={day} onWaehlen={setDay} />

      <div className="plan-spalten">
        <TagesplanKarte key={day} day={day} />
        <div className="stapel">
          <Card title="Freie Zeit" sub={`${formatDuration(capacity.freeMinutes)} von ${formatDuration(capacity.wakingMinutes)} Wachzeit`}>
            <div className="freie-fenster" style={{ marginTop: 0 }}>
              {slots.length === 0
                ? <span className="small muted">Der Tag ist voll.</span>
                : slots.map((s) => (
                  <span key={s.start} className="fenster">{s.start}–{s.end === '00:00' ? '24:00' : s.end} <span className="muted">{formatDuration(s.minutes)}</span></span>
                ))}
            </div>
          </Card>
          {day >= heute && <NochEinplanen day={day} />}
        </div>
      </div>
    </>
  )
}

/** Sieben Tage zum Antippen. Punkt = Termin, Zahl = offene Aufgaben. */
function WochenLeiste({ day, onWaehlen }: { day: string; onWaehlen: (d: string) => void }) {
  const data = useData()
  const heute = todayString()
  const montag = startOfWeek(day)
  const plaene = useMemo(() => daysInRange(montag, endOfWeek(montag)).map((d) => tagesplan(data, d, heute)),
    [data.tasks, data.events, data.timeBlocks, data.dayAssignments, data.dayTypes, montag, heute])
  return (
    <div className="wochen-leiste mb16" role="group" aria-label="Tag der Woche wählen">
      {plaene.map((p) => {
        const offen = p.gesamt - p.erledigt.length
        const termine = p.zeitplan.filter((e) => e.art === 'termin').length
        return (
          <button key={p.day} className={`${p.day === day ? 'gewaehlt' : ''}${p.day === heute ? ' heute' : ''}`}
            aria-pressed={p.day === day} onClick={() => onWaehlen(p.day)}
            aria-label={`${formatDay(p.day, 'long')}, ${termine} Termine, ${offen} offene Aufgaben`}>
            <span className="wl-name">{weekdayShort(p.day)}</span>
            <span className="wl-zahl">{Number(p.day.slice(8))}</span>
            <span className="wl-schicht" style={p.tagesart ? { background: p.tagesart.color ?? 'var(--surface-3)', color: '#fff' } : undefined}>
              {p.tagesart?.short_code ?? ''}
            </span>
            <span className="wl-info">
              {termine > 0 && <span className="wl-punkt" />}
              {offen > 0 && <span>{offen}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Überfälliges und Aufgaben ohne Tag: ein Tipp legt sie auf den gezeigten Tag. */
function NochEinplanen({ day }: { day: string }) {
  const data = useData()
  const m = useMutations()
  const [editing, setEditing] = useState<Task | null>(null)
  const heute = todayString()
  const liste = useMemo(() => {
    const { gruppen } = aufgabenGruppen(data.tasks, heute)
    const von = (k: string) => gruppen.find((g) => g.key === k)?.items ?? []
    // Überfälliges steht auf dem heutigen Tag ohnehin im Plan.
    return [...(day === heute ? [] : von('ueberfaellig')), ...von('ohne')]
  }, [data.tasks, heute, day])
  if (!liste.length) return null
  return (
    <Card title="Noch einplanen" sub={`Plus legt die Aufgabe auf ${day === heute ? 'heute' : `den ${formatDay(day, 'short')}`}.`} className="pad0">
      <div className="list">
        {liste.map((t) => (
          <div className="list-row" key={t.id}>
            <button className="btn btn-sm" aria-label={`${t.title} auf diesen Tag legen`}
              onClick={() => m.patch('tasks', t.id, verschiebePatch(t, day), 'Eingeplant')}><Icon name="plus" size={16} /></button>
            <button className="list-main" style={{ textAlign: 'left' }} onClick={() => setEditing(t)}>
              <span className="list-title">{t.title}</span>
              {t.duration_minutes ? <span className="list-sub">{formatDuration(t.duration_minutes)}</span> : null}
            </button>
          </div>
        ))}
      </div>
      {editing && <TaskEditor task={editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

export function DayTypePicker({ day }: { day: string }) {
  const data = useData()
  const m = useMutations()
  const assignment = data.dayAssignments.find((a) => !a.deleted_at && a.day === day)
  const current = assignment ? data.dayTypes.find((t) => t.id === assignment.day_type_id) : null

  return (
    <select className="select" style={{ width: 'auto' }} value={current?.id ?? ''} aria-label="Tagesart"
      onChange={(e) => {
        const id = e.target.value
        if (!id) { if (assignment) m.remove('day_assignments', assignment.id, 'Tagesart entfernt'); return }
        if (assignment) m.patch('day_assignments', assignment.id, { day_type_id: id }, 'Tagesart geändert')
        else m.create('day_assignments', { day, day_type_id: id }, 'Tagesart gesetzt')
      }}>
      <option value="">Tagesart wählen…</option>
      {data.dayTypes.filter((t) => !t.deleted_at).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
  )
}
