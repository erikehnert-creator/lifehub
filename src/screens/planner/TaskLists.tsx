/**
 * PLAN · AUFGABEN – alles Offene, nach Lage geordnet, jede Aufgabe genau einmal.
 */
import { useMemo, useState } from 'react'
import { Card, Empty } from '../../ui/components'
import { SchnellZeile, TodoZeile, VerschiebenDialog } from '../../ui/tagesplan'
import { useData, useMutations } from '../../state/store'
import { formatDay, relativeDay, todayString, weekdayShort } from '../../core/dates'
import { toggleTaskPatch, progressPatch } from '../../core/planner'
import { aufgabenGruppen } from '../../core/tagesplan'
import type { Task } from '../../core/types'
import { TaskEditor } from './TaskEditor'

/** So viele erledigte Aufgaben auf einmal – der Rest auf Knopfdruck. */
const ERLEDIGT_STUFE = 40

export function AllTasksView({ openQuickAdd, mitErledigten }: { openQuickAdd: (kind?: any) => void; mitErledigten?: boolean }) {
  const data = useData()
  const m = useMutations()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Task | null>(null)
  const [verschieben, setVerschieben] = useState<Task | null>(null)
  const [mehr, setMehr] = useState(ERLEDIGT_STUFE)
  const heute = todayString()

  const q = query.trim().toLowerCase()
  const tasks = useMemo(
    () => (q ? data.tasks.filter((t) => `${t.title} ${t.description ?? ''}`.toLowerCase().includes(q)) : data.tasks),
    [data.tasks, q],
  )
  const { gruppen, wiederkehrend } = useMemo(() => aufgabenGruppen(tasks, heute), [tasks, heute])
  const erledigt = useMemo(() => (mitErledigten ? tasks
    .filter((t) => !t.deleted_at && t.status === 'done')
    .sort((a, b) => ((a.completed_at ?? '') < (b.completed_at ?? '') ? 1 : -1)) : []), [tasks, mitErledigten])

  const wann = (t: Task): string | null => {
    const tag = t.scheduled_on ?? t.due_on
    if (!tag) return null
    return `${!t.scheduled_on ? 'bis ' : ''}${weekdayShort(tag)} ${formatDay(tag, 'short')}${t.scheduled_time ? ` ${t.scheduled_time}` : ''}`
  }
  const zeile = (t: Task, marke?: string | null) => (
    <TodoZeile key={t.id} task={t} day={heute} uhrzeit={marke}
      onToggle={() => m.patch('tasks', t.id, toggleTaskPatch(t), t.status === 'done' ? 'Wieder geöffnet' : 'Erledigt')}
      onProgress={(d) => m.patch('tasks', t.id, progressPatch(t, d))}
      onOpen={() => setEditing(t)} onMove={() => setVerschieben(t)} />
  )

  return (
    <>
      <Card><SchnellZeile day={null} platzhalter="Neue Aufgabe ohne Tag" /></Card>
      <div className="row">
        <input className="input" style={{ flex: 1 }} placeholder="Aufgaben durchsuchen…" aria-label="Aufgaben durchsuchen"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn nur-schreibtisch" onClick={() => openQuickAdd('task')}>Ausführlich eintragen</button>
      </div>
      {gruppen.length === 0 && wiederkehrend.length === 0 && erledigt.length === 0 && (
        <Empty kompakt title={q ? 'Nichts gefunden.' : 'Keine offenen Aufgaben.'} />
      )}
      {gruppen.map((g) => (
        <Card key={g.key} title={`${g.label} (${g.items.length})`} className="pad0">
          <div className="list">
            {g.items.map((t) => zeile(t, g.key === 'heute' || g.key === 'morgen' ? t.scheduled_time : wann(t)))}
          </div>
        </Card>
      ))}
      {wiederkehrend.length > 0 && (
        <Card title={`Wiederkehrend (${wiederkehrend.length})`} sub="Kommen von selbst. Gezeigt ist jeweils der nächste Tag." className="pad0">
          <div className="list">
            {wiederkehrend.map(({ task, weitere }) => (
              <button key={task.id} className="list-row" onClick={() => setEditing(task)}>
                <span className="list-main">
                  <span className="list-title">{task.title}</span>
                  <span className="list-sub">
                    nächstes Mal {relativeDay(task.scheduled_on!, heute)}{weitere > 0 ? ` · danach noch ${weitere}× eingeplant` : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}
      {erledigt.length > 0 && (
        <Card title={`Erledigt (${erledigt.length})`} className="pad0">
          <div className="list">
            {erledigt.slice(0, mehr).map((t) => zeile(t))}
            {erledigt.length > mehr && (
              <button className="list-row small muted" onClick={() => setMehr(mehr + ERLEDIGT_STUFE)}>Weitere zeigen</button>
            )}
          </div>
        </Card>
      )}
      {editing && <TaskEditor task={editing} onClose={() => setEditing(null)} />}
      {verschieben && <VerschiebenDialog task={verschieben} onClose={() => setVerschieben(null)} />}
    </>
  )
}
