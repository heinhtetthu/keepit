import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AtSign, CheckCheck, FileText, Inbox as InboxIcon, Laptop, ListTodo, Plus, ScrollText, Search, UserRound } from 'lucide-react'
import { errorMessage, patchRows, useCollabMutation, useMentions, useTaskCounts, useTasks, type Mention, type TaskCounts } from '@workspace/core'
import { Button } from '@/components/ui/button'
import Avatar from '@/components/ui/avatar'
import { toast } from '@/components/ui/toaster'
import { EmptyState, Tabs } from '@/components/assets/shared'
import { MentionText } from '@/components/collab/mentions'
import TaskCard from '@/components/collab/TaskCard'
import TaskDialog from '@/components/collab/TaskDialog'
import { timeAgo } from '@/store/recent'
import { cn } from '@/lib/utils'

const TASK_VIEWS = {
  mine: { label: 'Tasks for me', scope: 'mine', status: 'open', empty: 'Nothing for you to do', hint: 'Tasks given to you or your team show here.' },
  created: { label: 'I asked for', scope: 'created', status: 'open', empty: 'You are not waiting for anything', hint: 'Tasks you give to others show here until they are done.' },
  all: { label: 'All open tasks', scope: 'all', status: 'open', empty: 'No open tasks', hint: 'Add a task from any asset, employee, record or document.' },
  done: { label: 'Done', scope: 'all', status: 'done', empty: 'Nothing finished yet', hint: 'Finished tasks are kept here.' },
} as const
type TaskView = keyof typeof TASK_VIEWS
type View = 'everything' | 'mentions' | TaskView
const ORDER: View[] = ['everything', 'mentions', 'mine', 'created', 'all', 'done']
const ENTITY = { asset: Laptop, employee: UserRound, record: ScrollText, document: FileText }

/** Old links to the Tasks page. */
export function TasksRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/inbox${search || '?view=mine'}`} replace />
}

/** What needs you: messages that mention you or your teams, and tasks. */
export default function Inbox() {
  const [sp, setSp] = useSearchParams()
  const asked = sp.get('view') as View | null
  const view: View = asked && ORDER.includes(asked) ? asked : 'everything'
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const { data: counts } = useTaskCounts()
  const go = (x: View) => { setPage(1); setSp(x === 'everything' ? {} : { view: x }, { replace: true }) }
  const text = q.trim() || undefined
  const label = (v: View) => (v === 'everything' ? 'For me' : v === 'mentions' ? 'Mentions' : TASK_VIEWS[v].label)
  const count = (v: View) => (!counts ? undefined : v === 'everything' ? (counts.mentions ?? 0) + counts.mine : counts[v])
  const readAll = useCollabMutation((api, _: void) => api.collab.readMentions(), READ_ALL)
  const sub = [counts?.mentions ? `${counts.mentions} unread ${counts.mentions === 1 ? 'mention' : 'mentions'}` : '', counts?.overdue ? `${counts.overdue} overdue ${counts.overdue === 1 ? 'task' : 'tasks'}` : ''].filter(Boolean).join(' · ')
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><InboxIcon className="h-5 w-5 text-gray-600" /></div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">Inbox</h1>
          <p className="truncate text-sm text-gray-500">{sub || 'Mentions and tasks for you and your teams.'}</p>
        </div>
        {!!counts?.mentions && (view === 'everything' || view === 'mentions') && (
          <Button size="sm" variant="outline" onClick={() => readAll.mutate(undefined, { onError: (e) => toast.error(errorMessage(e)) })}><CheckCheck className="h-4 w-4" /><span className="max-sm:sr-only">Mark mentions read</span></Button>)}
        <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /><span className="max-sm:sr-only">New task</span></Button>
      </div>
      <Tabs value={view} onChange={go} tabs={ORDER.map((k) => ({ key: k, label: label(k), count: count(k) }))} />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Search messages, tasks or people…" aria-label="Search the inbox"
          className="h-10 w-full rounded-lg border border-input bg-white pl-9 pr-3 text-sm text-gray-900 shadow-soft outline-none transition focus:border-primary focus:shadow-glow" />
      </div>
      {view === 'everything' ? (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <Section icon={<AtSign />} title="Mentions" onAll={() => go('mentions')}><Mentions q={text} size={5} /></Section>
          <Section icon={<ListTodo />} title="Tasks for me" onAll={() => go('mine')}><TaskList view="mine" q={text} size={10} /></Section>
        </div>
      ) : view === 'mentions' ? <Mentions q={text} size={25} page={page} onPage={setPage} />
        : <TaskList view={view} q={text} size={25} page={page} onPage={setPage} />}
      {adding && <TaskDialog onClose={() => setAdding(false)} />}
    </div>
  )
}

function Section({ icon, title, onAll, children }: { icon: React.ReactNode; title: string; onAll: () => void; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-gray-400">{icon}{title}</h2>
        <button onClick={onAll} className="press rounded-md px-1.5 py-1 text-xs font-medium text-primary hover:underline">See all</button>
      </div>
      {children}
    </section>
  )
}

const State = ({ children }: { children: React.ReactNode }) => <p className="py-10 text-center text-sm text-gray-500">{children}</p>

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage?: (p: number) => void }) {
  if (!onPage || pages <= 1) return null
  return (
    <div className="flex items-center justify-center gap-3 pt-2 text-sm text-gray-500">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      Page {page} of {pages}
      <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  )
}

function TaskList({ view, q, size, page = 1, onPage }: { view: TaskView; q?: string; size: number; page?: number; onPage?: (p: number) => void }) {
  const v = TASK_VIEWS[view]
  const { data, isLoading, error } = useTasks({ scope: v.scope, status: v.status, q, page, page_size: size })
  if (isLoading) return <State>Loading…</State>
  if (error) return <State>{errorMessage(error)}</State>
  if (!data?.items.length) return <EmptyState icon={<ListTodo className="h-8 w-8" />} title={q ? 'No tasks match' : v.empty}>{q ? 'Try other words or another tab.' : v.hint}</EmptyState>
  return <><ul className="space-y-2">{data.items.map((t) => <TaskCard key={t.id} task={t} showItem />)}</ul><Pager page={data.page} pages={data.total_pages} onPage={onPage} /></>
}

// Reading shows at once here, in the sidebar number and under the bell.
const less = (old: TaskCounts, by: number) => ({ ...old, mentions: Math.max(0, (old.mentions ?? 0) - by) })
const READ_ALL = [
  { key: ['mentions'], update: (old: any) => ({ ...old, items: old.items.map((m: Mention) => ({ ...m, unread: false })) }) },
  { key: ['tasks', 'counts'], update: (old: any) => ({ ...old, mentions: 0 }) },
]

function Mentions({ q, size, page = 1, onPage }: { q?: string; size: number; page?: number; onPage?: (p: number) => void }) {
  const { data, isLoading, error } = useMentions({ q, page, page_size: size })
  const navigate = useNavigate()
  const read = useCollabMutation((api, id: number) => api.collab.readMentions([id]), [
    { key: ['mentions'], update: (old, id) => patchRows(old, [id], (m) => ({ ...m, unread: false })) },
    { key: ['tasks', 'counts'], update: (old) => less(old, 1) },
  ])
  if (isLoading) return <State>Loading…</State>
  if (error) return <State>{errorMessage(error)}</State>
  if (!data?.items.length) return <EmptyState icon={<AtSign className="h-8 w-8" />} title={q ? 'No messages match' : 'Nobody has mentioned you yet'}>{q ? 'Try other words.' : 'When someone writes @ and your name, or a team you are in, the message shows here.'}</EmptyState>
  return (
    <>
      <ul className="space-y-2">
        {data.items.map((m) => {
          const Icon = ENTITY[m.entity_type]
          const open = () => { if (m.unread) read.mutate(m.id) }
          return (
            <li key={m.id} onClick={(e) => { if (!m.link || (e.target as Element).closest('a,button') || window.getSelection()?.toString()) return; open(); navigate(m.link) }}
              className={cn('flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-3 shadow-soft transition-colors hover:border-gray-300 sm:p-4', m.unread && 'border-primary/30 bg-primary-soft/40')}>
              <Avatar name={m.author_name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium text-gray-900">{m.author_name}</span>
                  <span className="shrink-0 text-xs text-gray-500">{timeAgo(new Date(m.created_at).getTime())}</span>
                  {m.unread && <span role="img" className="ml-auto h-2 w-2 shrink-0 self-center rounded-full bg-primary" aria-label="Unread" />}
                </p>
                <p className="text-xs text-gray-500">mentioned {m.to_me ? 'you' : 'your team'}</p>
                <MentionText body={m.body} className="mt-1.5 line-clamp-4" />
                {m.link && <Link to={m.link} onClick={open} className="mt-2 flex max-w-full items-center gap-1.5 text-xs font-medium text-primary hover:underline"><Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" /><span className="truncate">{m.entity_label}</span></Link>}
              </div>
            </li>
          )
        })}
      </ul>
      <Pager page={data.page} pages={data.total_pages} onPage={onPage} />
    </>
  )
}
