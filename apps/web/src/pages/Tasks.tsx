import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ListTodo, Plus, Search } from 'lucide-react'
import { errorMessage, useTaskCounts, useTasks } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { EmptyState, Tabs } from '@/components/assets/shared'
import TaskCard from '@/components/collab/TaskCard'
import TaskDialog from '@/components/collab/TaskDialog'

const VIEWS = {
  mine: { label: 'For me', scope: 'mine', status: 'open', empty: 'Nothing for you to do', hint: 'Tasks given to you or your team show here.' },
  created: { label: 'I asked for', scope: 'created', status: 'open', empty: 'You are not waiting for anything', hint: 'Tasks you give to others show here until they are done.' },
  all: { label: 'All open', scope: 'all', status: 'open', empty: 'No open tasks', hint: 'Add a task from any asset, employee, record or document.' },
  done: { label: 'Done', scope: 'all', status: 'done', empty: 'Nothing finished yet', hint: 'Finished tasks are kept here.' },
} as const
type View = keyof typeof VIEWS

/** Everything people have asked each other to do, on any page. */
export default function Tasks() {
  const [sp, setSp] = useSearchParams()
  const asked = sp.get('view') ?? 'mine'
  const view: View = asked in VIEWS ? (asked as View) : 'mine'
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const v = VIEWS[view]
  const { data: counts } = useTaskCounts()
  const { data, isLoading, error } = useTasks({ scope: v.scope, status: v.status, q: q.trim() || undefined, page, page_size: 25 })
  const go = (x: View) => { setPage(1); setSp({ view: x }, { replace: true }) }
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><ListTodo className="h-5 w-5 text-gray-600" /></div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">Tasks</h1>
          <p className="text-sm text-gray-500">{counts?.overdue ? `${counts.overdue} of yours ${counts.overdue === 1 ? 'is' : 'are'} overdue.` : 'What needs updating, adding, deleting or checking, and by whom.'}</p>
        </div>
        <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />New task</Button>
      </div>
      <Tabs value={view} onChange={go} tabs={(Object.keys(VIEWS) as View[]).map((k) => ({ key: k, label: VIEWS[k].label, count: counts?.[k] }))} />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Search tasks, items or people…" aria-label="Search tasks"
          className="h-10 w-full rounded-lg border border-input bg-white pl-9 pr-3 text-sm text-gray-900 shadow-soft outline-none transition focus:border-primary focus:shadow-glow" />
      </div>
      {isLoading ? <p className="py-10 text-center text-sm text-gray-400">Loading…</p>
        : error ? <p className="py-10 text-center text-sm text-gray-500">{errorMessage(error)}</p>
        : !data?.items.length ? <EmptyState icon={<ListTodo className="h-8 w-8" />} title={q.trim() ? 'No tasks match' : v.empty}>{q.trim() ? 'Try other words or another tab.' : v.hint}</EmptyState>
        : <ul className="space-y-2">{data.items.map((t) => <TaskCard key={t.id} task={t} showItem />)}</ul>}
      {data && data.total_pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm text-gray-500">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          Page {data.page} of {data.total_pages}
          <Button size="sm" variant="outline" disabled={page >= data.total_pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {adding && <TaskDialog onClose={() => setAdding(false)} />}
    </div>
  )
}
