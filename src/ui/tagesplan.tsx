/**
 * Der Tagesplan: oben alles mit Uhrzeit der Reihe nach, darunter die To-dos
 * zum Abhaken, ganz unten eine Zeile zum schnellen Eintragen.
 *
 * Steht groß auf „Heute" und unter Plan → Tag – dieselbe Ansicht, dieselbe
 * Rechnung (core/tagesplan.ts). Die Uhrzeit ist das größte Element der Zeile,
 * weil beim Blick aufs Handy „wann" die Frage ist.
 */
import React, { useMemo, useState } from 'react'
import { Modal } from './components'
import { Icon } from './icons'
import { TaskDetail, TerminDetail } from './detailSheet'
import { useData, useMutations } from '../state/store'
import { addDays, formatDay, formatDuration, relativeDay, startOfWeek, todayString, weekdayLong, weekdayShort } from '../core/dates'
import { dringlichkeit, progressPatch, toggleTaskPatch } from '../core/planner'
import { demnaechst, leseSchnelltext, neueAufgabe, offeneAnzahl, tagesplan, verschiebePatch, type PlanEintrag } from '../core/tagesplan'
import { losfahrenUm } from '../core/erinnerungen'
import type { CalendarEvent, Task } from '../core/types'
import { TaskEditor, EventEditor } from '../screens/planner/TaskEditor'

/** Wie spät es ist – rückt jede Minute vor, damit „vorbei" von selbst stimmt. */
function useUhrzeit(): string {
  const lies = () => new Date().toTimeString().slice(0, 5)
  const [uhr, setUhr] = useState(lies)
  React.useEffect(() => {
    const t = setInterval(() => setUhr(lies()), 30_000)
    return () => clearInterval(t)
  }, [])
  return uhr
}

export function TagesplanKarte({ day, kopf }: { day: string; kopf?: React.ReactNode }) {
  const data = useData()
  const m = useMutations()
  const today = todayString()
  const uhr = useUhrzeit()
  const [detailTask, setDetailTask] = useState<Task | null>(null)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const [detailEvent, setDetailEvent] = useState<CalendarEvent | null>(null)
  const [editEvent, setEditEvent] = useState<CalendarEvent | null>(null)
  const [verschieben, setVerschieben] = useState<Task | null>(null)

  const plan = useMemo(
    () => tagesplan(data, day, today),
    [data.tasks, data.events, data.timeBlocks, data.dayAssignments, data.dayTypes, day, today],
  )
  const offen = offeneAnzahl(plan)
  const aktuell = detailTask ? data.tasks.find((t) => t.id === detailTask.id) ?? detailTask : null

  const vorbei = (e: PlanEintrag) => {
    if (day !== today || e.von === null || e.art === 'aufgabe') return false
    // Endet es erst nach Mitternacht (Nachtschicht), ist es heute nicht vorbei.
    if (e.bis && e.bis <= e.von) return false
    return (e.bis ?? e.von) < uhr
  }
  const naechster = day === today
    ? plan.zeitplan.find((e) => e.art === 'termin' && e.von !== null && e.von >= uhr)?.id ?? null : null

  const zeile = (t: Task, mitZeit = false) => (
    <TodoZeile key={t.id} task={t} day={day} uhrzeit={mitZeit ? t.scheduled_time : null}
      onToggle={() => m.patch('tasks', t.id, toggleTaskPatch(t), t.status === 'done' ? 'Wieder geöffnet' : 'Erledigt')}
      onProgress={(d) => m.patch('tasks', t.id, progressPatch(t, d))}
      onOpen={() => setDetailTask(t)} onMove={() => setVerschieben(t)} />
  )

  return (
    <section className="tagesplan" aria-label={`Tagesplan ${formatDay(day)}`}>
      <div className="tagesplan-kopf">
        <div className="tagesplan-titel">
          <strong>{day === today ? 'Dein Tag' : weekdayLong(day)}</strong>
          <span className="muted">{formatDay(day, 'short')}{plan.tagesart ? ` · ${plan.tagesart.name}` : ''}</span>
        </div>
        {plan.gesamt > 0 && (
          <span className={`pill ${offen === 0 ? 'good' : ''}`}>
            {offen === 0 ? 'alles erledigt' : `${offen} offen`}
          </span>
        )}
        {kopf}
      </div>
      {plan.gesamt > 0 && (
        <div className="tagesplan-balken" role="progressbar" aria-valuemin={0} aria-valuemax={plan.gesamt}
          aria-valuenow={plan.erledigt.length} aria-label="Erledigte Aufgaben">
          <span style={{ width: `${(plan.erledigt.length / plan.gesamt) * 100}%` }} />
        </div>
      )}

      {plan.zeitplan.length > 0 && (
        <div className="termin-band" aria-label="Zeitplan">
          <div className="termin-band-liste">
            {plan.zeitplan.map((e) => {
              if (e.art === 'aufgabe') return zeile(e.task!, true)
              const los = e.event ? losfahrenUm(e.event) : null
              const inhalt = (
                <>
                  <span className="termin-zeit">
                    {e.von ?? 'ganztägig'}
                    {e.bis && <span className="termin-zeit-ende">bis {e.bis}</span>}
                  </span>
                  <span className="termin-farbe" style={{ background: e.farbe ?? 'var(--bereich-plan)' }} />
                  <span className="termin-text">
                    <span className="termin-titel">{e.titel}</span>
                    {(e.ort || e.event?.description || los) && (
                      <span className="termin-ort">
                        {[los ? `losfahren ${los}` : null, e.ort, e.event?.description].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                </>
              )
              const klasse = `${vorbei(e) ? ' vorbei' : ''}${e.id === naechster ? ' naechster' : ''}`
              return e.event ? (
                <button key={e.id} className={`termin-zeile${klasse}`} onClick={() => setDetailEvent(e.event!)} title={`${e.titel} öffnen`}>
                  {inhalt}
                  <span className="termin-pfeil" aria-hidden="true"><Icon name="pfeil-rechts" size={16} /></span>
                </button>
              ) : (
                <div key={e.id} className={`plan-zeile${klasse}`}>{inhalt}</div>
              )
            })}
          </div>
        </div>
      )}

      <div className="list todo-liste">
        {plan.offen.map((t) => zeile(t))}
        {plan.zeitplan.length === 0 && plan.gesamt === 0 && (
          <div className="small muted tagesplan-leer">Noch nichts geplant. Trag unten das Erste ein.</div>
        )}
        {plan.erledigt.map((t) => zeile(t))}
      </div>

      <SchnellZeile day={day} />

      {aktuell && !editTask && (
        <TaskDetail task={aktuell} today={today} onClose={() => setDetailTask(null)}
          onToggle={() => m.patch('tasks', aktuell.id, toggleTaskPatch(aktuell))}
          onEdit={() => setEditTask(aktuell)} />
      )}
      {detailEvent && !editEvent && (
        <TerminDetail event={data.events.find((x) => x.id === detailEvent.id) ?? detailEvent} today={today}
          onClose={() => setDetailEvent(null)} onEdit={() => setEditEvent(detailEvent)} />
      )}
      {editTask && <TaskEditor task={editTask} onClose={() => { setEditTask(null); setDetailTask(null) }} />}
      {editEvent && <EventEditor event={editEvent} onClose={() => { setEditEvent(null); setDetailEvent(null) }} />}
      {verschieben && <VerschiebenDialog task={verschieben} onClose={() => setVerschieben(null)} />}
    </section>
  )
}

/** Eine To-do-Zeile: großes Häkchen links, Titel, rechts Verschieben. */
export function TodoZeile({ task, day, uhrzeit, onToggle, onProgress, onOpen, onMove }: {
  task: Task; day: string; uhrzeit?: string | null
  onToggle: () => void; onProgress: (d: 1 | -1) => void; onOpen: () => void; onMove: () => void
}) {
  const fertig = task.status === 'done'
  const d = dringlichkeit(task)
  const teile = !!task.progress_total && task.progress_total > 1
  const angaben = fertig ? '' : [
    task.duration_minutes ? formatDuration(task.duration_minutes) : null,
    task.scheduled_on && task.scheduled_on < day && !task.scheduled_end_on ? `von ${relativeDay(task.scheduled_on)}` : null,
    task.carried_count > 1 ? `${task.carried_count}× verschoben` : null,
    task.description,
  ].filter(Boolean).join(' · ')
  return (
    <div className={`list-row todo-zeile${fertig ? ' done' : ''}`}>
      <button className={`checkbox${fertig ? ' checked' : ''}`} onClick={teile && !fertig ? () => onProgress(1) : onToggle}
        aria-label={fertig ? `${task.title} wieder öffnen` : `${task.title} erledigt`}>✓</button>
      {uhrzeit && <span className="todo-zeit">{uhrzeit}</span>}
      <button className="list-main" style={{ textAlign: 'left' }} onClick={onOpen} title="Aufgabe öffnen">
        <span className="list-title">
          {task.title}{teile && <span className="muted"> {task.progress_done ?? 0}/{task.progress_total}</span>}
        </span>
        {!fertig && (angaben || task.priority >= 3 || (d.level >= 2 && task.due_on)) && (
          <span className="list-sub">
            {task.priority >= 3 && <span className="pill crit">wichtig</span>}
            {d.level >= 2 && task.due_on && <span className={`pill ${d.status === 'red' ? 'crit' : 'warn'}`}>{d.label}</span>}
            {angaben}
          </span>
        )}
      </button>
      {teile && (task.progress_done ?? 0) > 0 && (
        <button className="btn btn-sm btn-ghost" onClick={() => onProgress(-1)} aria-label="Ein Teil weniger fertig">−</button>
      )}
      {!fertig && (
        <button className="btn btn-sm btn-ghost todo-schieben" onClick={onMove} aria-label={`${task.title} verschieben`} title="Auf einen anderen Tag legen">
          <Icon name="kalender" size={17} />
        </button>
      )}
    </div>
  )
}

/** Eintippen, Enter, fertig. „17:30 Einkaufen" bekommt gleich die Uhrzeit. */
export function SchnellZeile({ day, platzhalter }: { day: string | null; platzhalter?: string }) {
  const m = useMutations()
  const [text, setText] = useState('')
  const anlegen = (e: React.FormEvent) => {
    e.preventDefault()
    const { title, time } = leseSchnelltext(text)
    if (!title) return
    m.create('tasks', neueAufgabe({ title, day, time: day ? time : null }), 'Eingetragen')
    setText('')
  }
  return (
    <form className="schnell-zeile" onSubmit={anlegen}>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="done"
        aria-label="Neues To-do" placeholder={platzhalter ?? 'Neues To-do, z. B. 17:30 Einkaufen'} />
      <button className="btn btn-primary" type="submit" disabled={!text.trim()} aria-label="To-do eintragen"><Icon name="plus" size={18} /></button>
    </form>
  )
}

/** Auf einen anderen Tag legen – ein Tipp für die üblichen Fälle. */
export function VerschiebenDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const m = useMutations()
  const today = todayString()
  const samstag = addDays(startOfWeek(today), 5)
  const montag = addDays(startOfWeek(today), 7)
  const [eigener, setEigener] = useState('')
  const ziele: [string, string][] = [
    ['Heute', today], ['Morgen', addDays(today, 1)], ['Übermorgen', addDays(today, 2)],
    ...(samstag > addDays(today, 2) ? [['Samstag', samstag] as [string, string]] : []),
    ...(montag > addDays(today, 2) ? [['Nächsten Montag', montag] as [string, string]] : []),
  ]
  const leg = (tag: string | null) => {
    m.patch('tasks', task.id, verschiebePatch(task, tag), tag ? `Liegt jetzt am ${weekdayShort(tag)} ${formatDay(tag, 'short')}` : 'Ohne Tag')
    onClose()
  }
  return (
    <Modal open title={`„${task.title}“ verschieben`} onClose={onClose}>
      <div className="stapel eng">
        {ziele.filter(([, t]) => t !== task.scheduled_on).map(([name, tag]) => (
          <button key={tag} className="btn btn-lg verschieben-ziel" onClick={() => leg(tag)}>
            {name} <span className="muted">{weekdayShort(tag)} {formatDay(tag, 'short')}</span>
          </button>
        ))}
        {/* Mit Knopf: Das iPhone meldet beim Drehen am Datumsrad jeden Zwischenwert. */}
        <div className="row verschieben-datum">
          <input className="input" type="date" min={today} value={eigener} aria-label="Anderer Tag"
            onChange={(e) => setEigener(e.target.value)} />
          <button className="btn" disabled={!eigener || eigener < today} onClick={() => leg(eigener)}>Auf diesen Tag</button>
        </div>
        {!task.template_id && task.scheduled_on && (
          <button className="btn btn-ghost" onClick={() => leg(null)}>Noch keinen Tag festlegen</button>
        )}
      </div>
    </Modal>
  )
}

/** Was als Nächstes kommt: morgen in einer Zeile, danach die nächsten Termine. */
export function Demnaechst({ navigate }: { navigate: (r: string) => void }) {
  const data = useData()
  const today = todayString()
  const morgen = addDays(today, 1)
  const plan = useMemo(() => tagesplan(data, morgen, today),
    [data.tasks, data.events, data.timeBlocks, data.dayAssignments, data.dayTypes, morgen, today])
  const termine = useMemo(() => demnaechst(data.events, today, 30).slice(0, 5), [data.events, today])
  const schicht = plan.zeitplan.find((e) => e.art === 'schicht')
  const angaben = [
    schicht ? `${schicht.titel} ${schicht.von}–${schicht.bis}` : plan.tagesart?.name,
    plan.gesamt ? `${plan.gesamt} ${plan.gesamt === 1 ? 'Aufgabe' : 'Aufgaben'}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <section className="tagesplan demnaechst" aria-label="Demnächst">
      <div className="tagesplan-kopf"><div className="tagesplan-titel"><strong>Demnächst</strong></div></div>
      <button className="list-row" onClick={() => navigate(`#/plan?tag=${morgen}`)}>
        <span className="list-main">
          <span className="list-title">Morgen, {weekdayLong(morgen)}</span>
          <span className="list-sub">{angaben || 'noch nichts geplant'}</span>
        </span>
        <span className="muted"><Icon name="pfeil-rechts" size={16} /></span>
      </button>
      {termine.map((v) => (
        <button key={`${v.event.id}-${v.day}`} className="list-row" onClick={() => navigate(`#/plan?tag=${v.day}`)}>
          <span className="demnaechst-tag"><strong>{weekdayShort(v.day)}</strong><span>{formatDay(v.day, 'short')}</span></span>
          <span className="list-main">
            <span className="list-title">{v.event.title}</span>
            <span className="list-sub">
              {[v.event.all_day || !v.event.start_time ? 'ganztägig' : v.event.start_time, relativeDay(v.day, today), v.event.location].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className="muted"><Icon name="pfeil-rechts" size={16} /></span>
        </button>
      ))}
      {termine.length === 0 && <div className="small muted tagesplan-leer">In den nächsten 30 Tagen stehen keine Termine.</div>}
    </section>
  )
}
