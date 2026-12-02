/**
 * PLAN – der Rahmen: fünf Reiter und die Adressen dahinter.
 *
 * Aufgaben und Termine sind fachlich dasselbe Problem („was passiert wann")
 * und leben deshalb im selben Bereich. Die Ansichten liegen je in einer
 * eigenen Datei unter `planner/`.
 *
 * „Einrichten" sind Vorlagen und Arbeitsplan. Die früheren Adressen (inbox,
 * alle, vorlagen, arbeit, monat) bleiben gültig – automatik-e2e öffnet
 * /plan/vorlagen. `?tag=2026-12-03` öffnet einen bestimmten Tag; dorthin
 * führen Mitteilungen und „Demnächst".
 */
import { useState } from 'react'
import { Tabs, Segment } from '../ui/components'
import { useData } from '../state/store'
import { CalendarView } from './Calendar'
import { DayView } from './planner/DayView'
import { WeekView } from './planner/WeekView'
import { AllTasksView } from './planner/TaskLists'
import { TemplatesView } from './planner/TemplatesView'
import { WorkView } from './planner/WorkView'

export { TaskEditor, EventEditor } from './planner/TaskEditor'

export function PlannerScreen({ sub, params, navigate, openQuickAdd }: {
  sub: string; params: Record<string, string>; navigate: (r: string) => void; openQuickAdd: (kind?: any) => void
}) {
  const data = useData()
  const inboxCount = data.tasks.filter((t) => !t.deleted_at && t.bucket === 'inbox' && t.status === 'open').length
  const reiter = sub === 'inbox' || sub === 'alle' ? 'aufgaben'
    : sub === 'vorlagen' || sub === 'arbeit' ? 'einrichten'
    : sub === 'monat' ? 'kalender' : sub
  const tabs = [
    { key: '', label: 'Tag' },
    { key: 'woche', label: 'Woche' },
    { key: 'kalender', label: 'Kalender' },
    { key: 'aufgaben', label: `Aufgaben${inboxCount ? ` (${inboxCount})` : ''}` },
    { key: 'einrichten', label: 'Einrichten' },
  ]
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Plan</div>
        </div>
        <div className="page-actions nur-schreibtisch">
          <button className="btn" onClick={() => openQuickAdd('event')}>+ Termin</button>
          <button className="btn btn-primary" onClick={() => openQuickAdd('task')}>+ Aufgabe</button>
        </div>
      </div>
      <Tabs tabs={tabs} active={reiter} onChange={(k) => navigate(`#/plan${k ? '/' + k : ''}`)} />
      {reiter === '' && <DayView key={params.tag ?? ''} startTag={params.tag} />}
      {reiter === 'kalender' && <CalendarView openQuickAdd={openQuickAdd} />}
      {reiter === 'woche' && <WeekView navigate={navigate} />}
      {reiter === 'aufgaben' && <AufgabenSeite openQuickAdd={openQuickAdd} startFilter={sub === 'alle' ? 'alle' : 'offen'} />}
      {reiter === 'einrichten' && <EinrichtenSeite start={sub === 'arbeit' ? 'arbeit' : 'vorlagen'} />}
    </div>
  )
}

/** Aufgaben – offene nach Lage gruppiert, die erledigten auf Wunsch. */
function AufgabenSeite({ openQuickAdd, startFilter }: {
  openQuickAdd: (kind?: any) => void
  startFilter: 'offen' | 'alle'
}) {
  const [filter, setFilter] = useState<'offen' | 'alle'>(startFilter)
  return (
    <div className="stapel">
      <div className="row">
        <Segment label="Aufgaben filtern" value={filter} onChange={setFilter} options={[
          { value: 'offen', label: 'Offen' },
          { value: 'alle', label: 'Mit erledigten' },
        ]} />
      </div>
      <AllTasksView openQuickAdd={openQuickAdd} mitErledigten={filter === 'alle'} />
    </div>
  )
}

/** Vorlagen und Arbeitsplan richten beide den Plan ein – eine Seite, zwei Teile. */
function EinrichtenSeite({ start }: { start: 'vorlagen' | 'arbeit' }) {
  const [teil, setTeil] = useState<'vorlagen' | 'arbeit'>(start)
  return (
    <div className="stapel">
      <div className="row">
        <Segment label="Einrichten" value={teil} onChange={setTeil} options={[
          { value: 'vorlagen', label: 'Vorlagen' },
          { value: 'arbeit', label: 'Arbeitsplan' },
        ]} />
      </div>
      {teil === 'vorlagen' ? <TemplatesView /> : <WorkView />}
    </div>
  )
}
