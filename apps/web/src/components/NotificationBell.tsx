import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, Bell, CalendarClock, CheckCheck, CircleCheck, Handshake, ListTodo, MessageSquare, ShieldCheck, Undo2 } from 'lucide-react'
import api from '@/lib/api'
import { cn } from '@/lib/utils'
import { useKeepOnScreen } from '@/components/ui/popover'
import BottomSheet, { useIsPhone } from '@/components/ui/sheet'

interface Item { id: number; kind: string; title: string; body: string | null; link: string | null; read: boolean; created_at: string }
interface Inbox { unread: number; items: Item[] }

const ICON: Record<string, typeof Bell> = { renewal: CalendarClock, borrow: Handshake, loaner: Undo2, warranty: ShieldCheck,
  mention: AtSign, comment: MessageSquare, task: ListTodo, task_done: CircleCheck }

function ago(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d < 30 ? `${d} d ago` : new Date(iso).toLocaleDateString()
}

/** The bell: mentions, comments, tasks, renewals due, overdue borrows, loaners to collect and warranties ending, for what you can see. */
export default function NotificationBell() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const phone = useIsPhone()
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useKeepOnScreen(panel, open)
  const { data } = useQuery<Inbox>({ queryKey: ['inbox'], queryFn: async () => (await api.get('/inbox', { params: { limit: 30 } })).data, refetchInterval: 60_000 })
  const unread = data?.unread ?? 0

  useEffect(() => {
    if (!open || phone) return
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away, true)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', esc) }
  }, [open, phone])

  const markRead = async (ids?: number[]) => {
    await qc.cancelQueries({ queryKey: ['inbox'] })
    qc.setQueryData<Inbox>(['inbox'], (old) => {
      if (!old) return old
      const now = old.items.filter((i) => !i.read && (!ids || ids.includes(i.id))).length
      return { ...old, unread: ids ? Math.max(0, old.unread - now) : 0, items: old.items.map((i) => (!ids || ids.includes(i.id) ? { ...i, read: true } : i)) }
    })
    try { await api.post('/inbox/read', ids ? { ids } : {}) } catch { /* the reload below shows what is really unread */ }
    for (const k of ['inbox', 'mentions', 'tasks']) void qc.invalidateQueries({ queryKey: [k] })  // the Inbox page shows the same mentions
  }
  const openItem = (i: Item) => {
    if (!i.read) void markRead([i.id])
    setOpen(false)
    if (i.link) navigate(i.link)
  }

  const readAll = unread > 0 && <button onClick={() => markRead()} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>
  const list = (
          <ul className="divide-y sm:max-h-[min(28rem,70vh)] sm:overflow-auto">
            {(data?.items ?? []).map((i) => {
              const Icon = ICON[i.kind] ?? Bell
              return (
                <li key={i.id}>
                  <button onClick={() => openItem(i)} className={cn('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-gray-50', !i.read && 'bg-primary-soft/40')}>
                    <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', i.read ? 'bg-gray-100 text-gray-500' : 'bg-primary-soft text-primary')}><Icon className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm', i.read ? 'text-gray-700' : 'font-medium text-gray-900')}>{i.title}</span>
                      {i.body && <span className="block truncate text-xs text-gray-500">{i.body}</span>}
                      <span className="block text-[11px] text-gray-400">{ago(i.created_at)}</span>
                    </span>
                    {!i.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                  </button>
                </li>
              )
            })}
            {!data?.items.length && <li className="px-4 py-10 text-center text-sm text-gray-400">You are all caught up.</li>}
          </ul>
  )

  return (
    <div ref={root} className="relative">
      <button onClick={() => setOpen(!open)} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open}
        className="press relative rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900">
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[1rem] animate-pop-in items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && phone && <BottomSheet title="Notifications" action={readAll} onClose={() => setOpen(false)}>{list}</BottomSheet>}
      {open && !phone && (
        <div ref={panel} className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-1.5rem))] animate-pop-in overflow-hidden rounded-2xl border bg-white shadow-pop">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <p className="text-sm font-semibold text-gray-900">Notifications</p>
            {readAll}
          </div>
          {list}
        </div>
      )}
    </div>
  )
}
