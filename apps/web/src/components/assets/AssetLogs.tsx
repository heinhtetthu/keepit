import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, CalendarClock, CheckCircle2, CircleAlert, CircleDashed, ClipboardCheck, Clock, Cpu, Handshake,
  Mail, MonitorCog, Pencil, Plus, ShieldCheck, StickyNote, Store, Trash2, Undo2, Wallet, Wrench,
} from 'lucide-react'
import { daysUntil, formatDate, formatMoney, todayISO, type Borrow, type Maintenance, type Repair } from '@workspace/core'
import { Button } from '@/components/ui/button'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { EmptyState } from './shared'

/* Repair, maintenance and borrow logs on the asset page: every field of each entry, newest first,
   with a short summary on top so the story of the asset reads at a glance. */

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gray'
const TONES: Record<Tone, string> = {
  green: 'bg-green-50 text-green-700 ring-green-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  gray: 'bg-gray-100 text-gray-600 ring-gray-500/20',
}

function Pill({ tone, icon, children }: { tone: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset [&_svg]:h-3 [&_svg]:w-3', TONES[tone])}>
      {icon}{children}
    </span>
  )
}

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="mt-0.5 shrink-0 text-gray-400 [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs text-gray-500">{label}</dt>
        <dd className="break-words text-sm text-gray-900">{children}</dd>
      </div>
    </div>
  )
}

function Notes({ text }: { text?: string | null }) {
  if (!text) return null
  return (
    <div className="mt-3 flex gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
      <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
      <p className="min-w-0 whitespace-pre-wrap break-words">{text}</p>
    </div>
  )
}

function Summary({ items }: { items: { label: string; value: ReactNode; hint?: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-gray-100 sm:grid-cols-4">
      {items.map((s) => (
        <div key={s.label} className="bg-white px-4 py-3">
          <p className="text-xs text-gray-500">{s.label}</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900">{s.value}</p>
          {s.hint && <p className="text-xs text-gray-400">{s.hint}</p>}
        </div>
      ))}
    </div>
  )
}

/** One entry on a vertical timeline: a dot on the left, a card on the right. */
function Entry({ dot, last, children }: { dot: ReactNode; last: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!last && <span aria-hidden className="absolute left-[15px] top-9 bottom-0 w-px bg-gray-200" />}
      <span className="z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-white [&_svg]:h-4 [&_svg]:w-4">{dot}</span>
      <article className="min-w-0 flex-1 animate-pop-in rounded-xl border bg-white p-4 shadow-soft">{children}</article>
    </li>
  )
}

function Toolbar({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      {action}
    </div>
  )
}

/** Sums per currency: "1,250 USD · 85,000 MMK". */
function totals(rows: { cost?: string | number | null; currency?: string | null }[]): string {
  const by = new Map<string, number>()
  for (const r of rows) {
    const n = Number(r.cost)
    if (r.cost == null || r.cost === '' || Number.isNaN(n) || n === 0) continue
    by.set(r.currency || '', (by.get(r.currency || '') ?? 0) + n)
  }
  return by.size ? [...by].map(([c, n]) => formatMoney(n, c || null)).join(' · ') : '-'
}

const daysBetween = (from: string, to: string) => Math.max(0, Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86_400_000))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const byDateDesc = <T,>(rows: T[], key: (r: T) => string) => [...rows].sort((a, b) => key(b).localeCompare(key(a)))

// ---------------------------------------------------------------- repairs

export function RepairLog({ repairs, canManage, onAdd, onEdit, onDelete }: {
  repairs: Repair[]; canManage: boolean; onAdd: () => void; onEdit: (r: Repair) => void; onDelete: (r: Repair) => void
}) {
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all')
  const open = repairs.filter((r) => r.status !== 'Complete')
  const rows = byDateDesc(repairs, (r) => r.repair_date).filter((r) => filter === 'all' || (filter === 'open' ? r.status !== 'Complete' : r.status === 'Complete'))
  const add = canManage && <Button size="sm" variant="outline" onClick={onAdd}><Plus className="mr-1 h-4 w-4" />Log repair</Button>
  if (!repairs.length) return <EmptyState icon={<Wrench className="h-6 w-6" />} title="No repairs">{add || 'Nothing has been sent for repair.'}</EmptyState>
  const latest = byDateDesc(repairs, (r) => r.repair_date)[0]
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={[
        { label: 'Repairs', value: repairs.length },
        { label: 'Open now', value: open.length, hint: open.length ? `since ${formatDate(byDateDesc(open, (r) => r.repair_date).at(-1)!.repair_date)}` : 'none in progress' },
        { label: 'Spent on repairs', value: <span className="text-base">{totals(repairs)}</span> },
        { label: 'Last repair', value: <span className="text-base">{formatDate(latest.repair_date)}</span>, hint: latest.vendor || undefined },
      ]} />
      <Toolbar title="Repair history" action={<div className="flex items-center gap-2">
        <Segmented value={filter} onChange={setFilter} options={[['all', 'All'], ['open', `In progress (${open.length})`], ['done', 'Complete']]} />
        {add}
      </div>} />
      {rows.length === 0 ? <p className="py-6 text-center text-sm text-gray-400">No repairs match.</p> : (
        <ol>
          {rows.map((r, i) => {
            const done = r.status === 'Complete'
            const age = daysBetween(r.repair_date, todayISO())
            const free = r.cost == null || Number(r.cost) === 0
            return (
              <Entry key={r.id} last={i === rows.length - 1}
                dot={done ? <CheckCircle2 className="text-green-600" /> : <Wrench className="text-amber-600" />}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-gray-500">{formatDate(r.repair_date)}{!done && ` · ${plural(age, 'day')} so far`}</p>
                    <h4 className="mt-0.5 whitespace-pre-wrap break-words font-medium text-gray-900">{r.issue}</h4>
                  </div>
                  <Pill tone={done ? 'green' : 'amber'} icon={done ? <CheckCircle2 /> : <Clock />}>{done ? 'Complete' : 'In progress'}</Pill>
                  {canManage && <RowMenu label="Repair actions" items={[
                    { label: 'Edit', icon: <Pencil />, onSelect: () => onEdit(r) },
                    { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => onDelete(r) },
                  ]} />}
                </div>
                <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Fact icon={<Store />} label="Repaired by">{r.vendor || <span className="text-gray-400">Not recorded</span>}</Fact>
                  <Fact icon={<ShieldCheck />} label="Warranty">{r.warranty || <span className="text-gray-400">Not covered</span>}</Fact>
                  <Fact icon={<Wallet />} label="Cost">{free ? <span className="text-gray-500">{r.warranty ? 'No charge (warranty)' : 'No charge'}</span> : <span className="font-medium tabular-nums">{formatMoney(r.cost, r.currency)}</span>}</Fact>
                </dl>
                <Notes text={r.notes} />
                {r.open_loaners?.length > 0 && (
                  <p className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-800">
                    Loaner still out: {r.open_loaners.map((l) => `${l.item_name} with ${l.borrower_name}`).join(', ')}
                  </p>
                )}
                <p className="mt-3 text-[11px] text-gray-400">Logged {new Date(r.created_at).toLocaleString()}</p>
              </Entry>
            )
          })}
        </ol>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- maintenance

const OK = new Set(['Good', 'Done', 'Not Applicable', 'Repaired'])
const componentTone = (s: string): Tone => (s === 'Not Applicable' ? 'gray' : OK.has(s) ? 'green' : /replace|bad|broken|fail|damag|not done/i.test(s) ? 'red' : 'amber')
const bodyTone = (s: string): Tone => (s === 'Good' || s === 'Repaired' ? 'green' : s === 'Fair' ? 'amber' : s === 'Needs Repair' ? 'red' : 'gray')

export function MaintenanceLog({ entries, canManage, onAdd, onEdit, onDelete }: {
  entries: Maintenance[]; canManage: boolean; onAdd: () => void; onEdit: (m: Maintenance) => void; onDelete: (m: Maintenance) => void
}) {
  const add = canManage && <Button size="sm" variant="outline" onClick={onAdd}><Plus className="mr-1 h-4 w-4" />Log maintenance</Button>
  if (!entries.length) return <EmptyState icon={<ClipboardCheck className="h-6 w-6" />} title="No maintenance logged">{add || 'No checks have been recorded.'}</EmptyState>
  const rows = byDateDesc(entries, (m) => m.maintenance_date)
  const issues = (m: Maintenance) => (m.components ?? []).filter((c) => !OK.has(c.status))
  const last = rows[0]
  const since = daysBetween(last.maintenance_date, todayISO())
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={[
        { label: 'Checks', value: entries.length },
        { label: 'Last check', value: <span className="text-base">{formatDate(last.maintenance_date)}</span>, hint: since === 0 ? 'today' : `${plural(since, 'day')} ago` },
        { label: 'Body now', value: <span className="text-base">{last.body_condition}</span> },
        { label: 'Open findings', value: issues(last).length, hint: issues(last).length ? 'on the last check' : 'all checks passed last time' },
      ]} />
      <Toolbar title="Maintenance checks" action={add} />
      <ol>
        {rows.map((m, i) => <MaintenanceEntry key={m.id} m={m} last={i === rows.length - 1} issues={issues(m)} canManage={canManage} onEdit={onEdit} onDelete={onDelete} />)}
      </ol>
    </div>
  )
}

function MaintenanceEntry({ m, last, issues, canManage, onEdit, onDelete }: {
  m: Maintenance; last: boolean; issues: NonNullable<Maintenance['components']>; canManage: boolean; onEdit: (m: Maintenance) => void; onDelete: (m: Maintenance) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const comps = m.components ?? []
  const shown = showAll ? comps : comps.filter((c) => !OK.has(c.status))
  const passed = comps.length - issues.length
  return (
    <Entry last={last} dot={issues.length ? <CircleAlert className="text-amber-600" /> : <ClipboardCheck className="text-green-600" />}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-gray-500">Maintenance check</p>
          <h4 className="mt-0.5 font-medium text-gray-900">{formatDate(m.maintenance_date)}</h4>
        </div>
        <Pill tone={issues.length ? 'amber' : 'green'} icon={issues.length ? <CircleAlert /> : <CheckCircle2 />}>
          {issues.length ? plural(issues.length, 'finding') : 'All checks passed'}
        </Pill>
        {canManage && <RowMenu label="Maintenance actions" items={[
          { label: 'Edit', icon: <Pencil />, onSelect: () => onEdit(m) },
          { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => onDelete(m) },
        ]} />}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Fact icon={<MonitorCog />} label="Asset status">{m.asset_status || <span className="text-gray-400">Not recorded</span>}</Fact>
        <Fact icon={<Cpu />} label="Operating system">{m.operating_system || <span className="text-gray-400">Not recorded</span>}</Fact>
        <Fact icon={<ShieldCheck />} label="Body condition"><Pill tone={bodyTone(m.body_condition)}>{m.body_condition}</Pill></Fact>
      </dl>
      {comps.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gray-500">Checklist · {passed} of {comps.length} fine</p>
            {issues.length < comps.length && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs font-medium text-primary hover:underline">
                {showAll ? 'Show findings only' : `Show all ${comps.length}`}
              </button>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-gray-500">Every component and task was fine.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {shown.map((c) => (
                <li key={c.component} className="flex items-start justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm">
                  <span className="min-w-0">
                    <span className="text-gray-800">{c.component}</span>
                    {c.notes && <span className="block break-words text-xs text-gray-500">{c.notes}</span>}
                  </span>
                  <Pill tone={componentTone(c.status)}>{c.status}</Pill>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Notes text={m.notes} />
      <p className="mt-3 text-[11px] text-gray-400">Logged {new Date(m.created_at).toLocaleString()}</p>
    </Entry>
  )
}

// ---------------------------------------------------------------- borrows

export function BorrowLog({ borrows, canManage, canLend, onLend, onReturn }: {
  borrows: Borrow[]; canManage: boolean; canLend: boolean; onLend: () => void; onReturn: (b: Borrow) => void
}) {
  const lend = canManage && canLend && <Button size="sm" variant="outline" onClick={onLend}><Plus className="mr-1 h-4 w-4" />Lend</Button>
  if (!borrows.length) return <EmptyState icon={<Handshake className="h-6 w-6" />} title="Never borrowed">{lend || 'This asset has not been lent out.'}</EmptyState>
  const rows = byDateDesc(borrows, (b) => b.borrowed_date)
  const out = borrows.find((b) => !b.returned_date)
  const returned = borrows.filter((b) => b.returned_date)
  const avg = returned.length ? Math.round(returned.reduce((n, b) => n + daysBetween(b.borrowed_date, b.returned_date!), 0) / returned.length) : null
  const late = returned.filter((b) => b.expected_return_date && b.returned_date! > b.expected_return_date).length
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={[
        { label: 'Times lent', value: borrows.length, hint: `${borrows.filter((b) => b.kind === 'loaner').length} as a repair loaner` },
        { label: 'Out now', value: <span className="text-base">{out ? out.borrower_name : 'In stock'}</span>, hint: out ? `since ${formatDate(out.borrowed_date)}` : undefined },
        { label: 'Usual loan', value: avg == null ? '-' : plural(avg, 'day'), hint: 'average of returned loans' },
        { label: 'Returned late', value: late, hint: `of ${returned.length} returned` },
      ]} />
      <Toolbar title="Borrow history" action={lend} />
      <ol>
        {rows.map((b, i) => {
          const open = !b.returned_date
          const dueIn = open ? daysUntil(b.expected_return_date) : null
          const lateBy = b.returned_date && b.expected_return_date && b.returned_date > b.expected_return_date ? daysBetween(b.expected_return_date, b.returned_date) : 0
          const length = daysBetween(b.borrowed_date, b.returned_date || todayISO())
          const status = open
            ? b.overdue ? <Pill tone="red" icon={<CircleAlert />}>Overdue{dueIn != null && ` by ${plural(-dueIn, 'day')}`}</Pill>
              : <Pill tone="violet" icon={<CircleDashed />}>Out{dueIn != null && (dueIn === 0 ? ' · due today' : ` · due in ${plural(dueIn, 'day')}`)}</Pill>
            : lateBy ? <Pill tone="amber" icon={<Undo2 />}>Returned {plural(lateBy, 'day')} late</Pill>
              : <Pill tone="green" icon={<Undo2 />}>Returned</Pill>
          return (
            <Entry key={b.id} last={i === rows.length - 1}
              dot={open ? <Handshake className={b.overdue ? 'text-red-600' : 'text-violet-600'} /> : <Undo2 className="text-green-600" />}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={b.borrower_name} size="sm" />
                  <div className="min-w-0">
                    <h4 className="truncate font-medium text-gray-900">
                      {b.employee_id ? <Link className="hover:underline" to={`/employees/${b.employee_id}?tab=borrows`}>{b.borrower_name}</Link> : b.borrower_name}
                    </h4>
                    {b.borrower_email && <a href={`mailto:${b.borrower_email}`} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:underline"><Mail className="h-3 w-3" />{b.borrower_email}</a>}
                  </div>
                </div>
                {b.kind === 'loaner' && <Pill tone="blue">Repair loaner</Pill>}
                {status}
                {open && canManage && <Button size="sm" variant="outline" onClick={() => onReturn(b)}><Undo2 className="mr-1 h-4 w-4" />Return</Button>}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
                <span><span className="text-xs text-gray-500">Borrowed </span>{formatDate(b.borrowed_date)}</span>
                <ArrowRight className="h-3.5 w-3.5 text-gray-400" />
                {open
                  ? <span><span className="text-xs text-gray-500">Due </span>{b.expected_return_date ? formatDate(b.expected_return_date) : <span className="text-gray-400">no date set</span>}</span>
                  : <span><span className="text-xs text-gray-500">Returned </span>{formatDate(b.returned_date)}</span>}
                <span className="ml-auto text-xs text-gray-500"><CalendarClock className="mr-1 inline h-3.5 w-3.5" />{plural(length, 'day')}{open ? ' so far' : ''}</span>
              </div>
              {!open && b.expected_return_date && <p className="mt-2 text-xs text-gray-500">Was due {formatDate(b.expected_return_date)}</p>}
              {b.kind === 'loaner' && b.covers_asset_name && (
                <p className="mt-2 text-xs text-gray-600">
                  Lent while {b.covers_asset_id ? <Link className="font-medium text-primary hover:underline" to={`/assets/${b.covers_asset_id}`}>{b.covers_asset_name}</Link> : b.covers_asset_name} was in repair
                </p>
              )}
              <Notes text={b.notes} />
              <p className="mt-3 text-[11px] text-gray-400">Logged {new Date(b.created_at).toLocaleString()}</p>
            </Entry>
          )
        })}
      </ol>
    </div>
  )
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="radiogroup" className="hidden rounded-lg border bg-gray-50 p-0.5 sm:inline-flex">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn('press rounded-md px-2.5 py-1 text-xs font-medium transition-colors', value === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
          {label}
        </button>
      ))}
    </div>
  )
}
