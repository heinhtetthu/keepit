import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, Check, ChevronDown, FileText, Laptop, ListTodo, Pencil, Play, RotateCcw, ScrollText, Trash2, UserRound } from 'lucide-react'
import { daysUntil, dropFrom, dropInside, errorMessage, formatDate, patchRows, useCollabMutation, type Task } from '@workspace/core'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import { toast } from '@/components/ui/toaster'
import { Pill } from '@/components/assets/LogKit'
import { useConfirm } from '@/components/assets/shared'
import { cn } from '@/lib/utils'
import { ACTIONS } from './actions'
import { TeamIcon } from './mentions'
import TaskDialog from './TaskDialog'

const ENTITY_ICON = { asset: Laptop, employee: UserRound, record: ScrollText, document: FileText }

function Due({ task }: { task: Task }) {
  if (!task.due_date) return null
  const left = daysUntil(task.due_date)
  const late = task.status !== 'done' && left !== null && left < 0
  const soon = task.status !== 'done' && left !== null && left >= 0 && left <= 2
  return (
    <span className={cn('inline-flex items-center gap-1', late ? 'font-medium text-red-600' : soon ? 'font-medium text-amber-700' : '')}>
      <CalendarClock className="h-3.5 w-3.5" />{late ? `Overdue, was due ${formatDate(task.due_date)}` : left === 0 && task.status !== 'done' ? 'Due today' : `Due ${formatDate(task.due_date)}`}
    </span>
  )
}

/** One task: tick it off, open the item it is on, or expand it for the details. */
export default function TaskCard({ task: t, showItem = false }: { task: Task; showItem?: boolean }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const { confirm, dialog } = useConfirm()
  const setStatus = useCollabMutation((api, status: Task['status']) => api.tasks.update(t.id, { status }), [
    { key: ['tasks'], update: (old, status) => patchRows(old, [t.id], (r) => ({ ...r, status })) },
    { key: ['discussion'], update: (old, status) => ({ ...old, tasks: patchRows(old.tasks, [t.id], (r) => ({ ...r, status })) }) },
  ])
  const remove = useCollabMutation((api, _: void) => api.tasks.remove(t.id), [
    ...dropFrom<void>(() => t.id, 'tasks'), { key: ['discussion'], update: (old) => dropInside(old, 'tasks', t.id) },
  ])
  const done = t.status === 'done'
  const action = ACTIONS.find((a) => a.id === t.action) ?? ACTIONS[4]
  const Entity = t.entity_type ? ENTITY_ICON[t.entity_type] : ListTodo
  const change = (status: Task['status'], said: string) => setStatus.mutate(status, { onSuccess: () => toast.success(said), onError: (e) => toast.error(errorMessage(e)) })

  return (
    <li className={cn('rounded-xl border bg-white shadow-soft', done && 'bg-gray-50/60')}>
      <div className="flex items-start gap-3 p-3 sm:p-4">
        <button type="button" disabled={!t.can_progress || setStatus.isPending} aria-label={done ? `Reopen "${t.title}"` : `Mark "${t.title}" done`} aria-pressed={done}
          onClick={() => change(done ? 'open' : 'done', done ? 'Task reopened' : 'Task done')}
          className={cn('press mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            done ? 'border-green-600 bg-green-600 text-white' : 'border-gray-300 hover:border-green-600')}>{done && <Check className="h-3 w-3" strokeWidth={3} />}</button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start gap-2 text-left">
            <span className={cn('min-w-0 flex-1 break-words text-sm font-medium text-gray-900', done && 'text-gray-500 line-through')}>{t.title}</span>
            <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
          </button>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-500">
            <Pill tone={t.action === 'delete' ? 'red' : t.action === 'add' ? 'green' : t.action === 'review' ? 'violet' : t.action === 'update' ? 'blue' : 'gray'} icon={<action.icon />}>{action.label}</Pill>
            {t.status === 'in_progress' && <Pill tone="amber">In progress</Pill>}
            <span className="inline-flex items-center gap-1.5">
              {t.assignee_team_id ? <span className="scale-75"><TeamIcon /></span> : <span className="scale-75"><Avatar name={t.assignee_name} size="sm" /></span>}
              {t.assignee_name ?? 'Nobody yet'}
            </span>
            {done ? t.completed_at && <span className="inline-flex items-center gap-1 text-green-700"><Check className="h-3.5 w-3.5" />Done {formatDate(t.completed_at)}{t.completed_by_name && ` by ${t.completed_by_name}`}</span> : <Due task={t} />}
          </div>
          {showItem && t.entity_label && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-600"><Entity className="h-3.5 w-3.5 shrink-0 text-gray-400" />
              {t.link ? <Link to={t.link} className="truncate font-medium text-primary hover:underline">{t.entity_label}</Link> : <span className="truncate">{t.entity_label}</span>}</p>
          )}
          {open && (
            <div className="mt-3 animate-page-in space-y-2 border-t pt-3 text-xs text-gray-500">
              {t.details ? <p className="whitespace-pre-wrap break-words text-sm text-gray-700">{t.details}</p> : <p>No details were added.</p>}
              <p>Added by {t.created_by_name} on {new Date(t.created_at).toLocaleString()}</p>
              {t.completed_at && <p>Done by {t.completed_by_name} on {new Date(t.completed_at).toLocaleString()}</p>}
            </div>
          )}
        </div>
        <RowMenu label={`Actions for ${t.title}`} items={[
          { label: 'Start', icon: <Play />, hidden: !t.can_progress || t.status !== 'open', onSelect: () => change('in_progress', 'Marked as in progress') },
          { label: 'Mark done', icon: <Check />, hidden: !t.can_progress || done, onSelect: () => change('done', 'Task done') },
          { label: 'Reopen', icon: <RotateCcw />, hidden: !t.can_progress || !done, onSelect: () => change('open', 'Task reopened') },
          { label: 'Edit', icon: <Pencil />, hidden: !t.can_edit, onSelect: () => setEditing(true) },
          { label: 'Delete', icon: <Trash2 />, danger: true, divider: true, hidden: !t.can_edit, onSelect: () => confirm('Delete task', `Delete “${t.title}”? This cannot be undone.`, () => remove.mutateAsync(undefined).then(() => toast.success('Task deleted')), 'Delete') },
        ]} />
      </div>
      {editing && <TaskDialog task={t} onClose={() => setEditing(false)} />}
      {dialog}
    </li>
  )
}
