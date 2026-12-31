import { tx } from '@/i18n'
import { createContext, useContext, useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, StickyNote } from 'lucide-react'
import { formatMoney, writeDateTime } from '@workspace/core'
import { cn } from '@/lib/utils'

/* Shared pieces for histories (assignments, repairs, maintenance, borrows, seats, renewals):
   a summary strip, then a timeline of cards that open for the full details. */

export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gray'
const TONES: Record<Tone, string> = {
  green: 'bg-green-50 text-green-700 ring-green-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  gray: 'bg-gray-100 text-gray-600 ring-gray-500/20',
}

export function Pill({ tone, icon, children }: { tone: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset [&_svg]:h-3 [&_svg]:w-3', TONES[tone])}>
      {icon}{children}
    </span>
  )
}

export function Facts({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('grid grid-cols-1 gap-3 sm:grid-cols-3', className)}>{children}</dl>
}

export function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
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

export const Missing = ({ children = tx('common:notRecorded') }: { children?: ReactNode }) => <span className="text-gray-400">{children}</span>

export function Notes({ text }: { text?: string | null }) {
  if (!text) return null
  return (
    <div className="mt-3 flex gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
      <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
      <p className="min-w-0 whitespace-pre-wrap break-words">{text}</p>
    </div>
  )
}

export function Logged({ at }: { at: string }) {
  return <p className="mt-3 text-[11px] text-gray-400">{tx('logs:loggedValue', { value: writeDateTime(new Date(at)) })}</p>
}

export function Summary({ items }: { items: { label: string; value: ReactNode; hint?: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-gray-100 sm:grid-cols-4">
      {items.map((s) => (
        <div key={s.label} className="min-w-0 bg-white px-4 py-3">
          <p className="text-xs text-gray-500">{s.label}</p>
          <p className="mt-0.5 break-words text-lg font-semibold tabular-nums text-gray-900">{s.value}</p>
          {s.hint && <p className="text-xs text-gray-400">{s.hint}</p>}
        </div>
      ))}
    </div>
  )
}

/** The "Expand all" button's latest wish; entries follow it, then can be toggled one by one. */
const AllOpen = createContext<{ open: boolean; turn: number }>({ open: false, turn: 0 })

/** Title, actions and an "Expand all" switch above a list of entries. */
export function Timeline({ title, action, count, grid, children }: { title: string; action?: ReactNode; count: number; grid?: boolean; children: ReactNode }) {
  const [all, setAll] = useState({ open: false, turn: 0 })
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        <div className="flex flex-wrap items-center gap-2">
          {count > 1 && (
            <button type="button" onClick={() => setAll((a) => ({ open: !a.open, turn: a.turn + 1 }))}
              className="press inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-800 [&_svg]:h-3.5 [&_svg]:w-3.5">
              {all.open ? <><ChevronsDownUp />{tx('logs:collapseAll')}</> : <><ChevronsUpDown />{tx('logs:expandAll')}</>}
            </button>
          )}
          {action}
        </div>
      </div>
      <AllOpen.Provider value={all}>
        {grid ? <ul className="grid items-start gap-3 md:grid-cols-2">{children}</ul> : <ol>{children}</ol>}
      </AllOpen.Provider>
    </div>
  )
}

function useOpen(first: boolean) {
  const all = useContext(AllOpen)
  const [open, setOpen] = useState(first)
  useEffect(() => { if (all.turn) setOpen(all.open) }, [all])
  return [open, setOpen] as const
}

interface CardProps {
  /** Small line above the title: usually the dates. */
  eyebrow?: ReactNode
  title: ReactNode
  /** One line under the title that says the most important facts while closed. */
  sub?: ReactNode
  leading?: ReactNode
  pills?: ReactNode
  /** Buttons and the row menu; clicks here don't open or close the card. */
  actions?: ReactNode
  /** Open at first (the newest entry, usually). */
  open?: boolean
  /** Read out by screen readers on the open/close button. */
  label: string
  children: ReactNode
}

function CardBody({ eyebrow, title, sub, leading, pills, actions, open: first = false, label, children }: CardProps) {
  const [open, setOpen] = useOpen(first)
  const toggle = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('a,button,[role="menu"]')) setOpen(!open) }
  return (
    <article className="min-w-0 flex-1 animate-pop-in rounded-xl border bg-white shadow-soft transition-shadow hover:shadow-lift">
      <div onClick={toggle} className="flex cursor-pointer items-start gap-3 p-3 sm:p-4">
        {leading}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
            <div className="min-w-0 flex-1 basis-40">
              {eyebrow && <p className="text-xs text-gray-500">{eyebrow}</p>}
              <h4 className="break-words font-medium text-gray-900">{title}</h4>
              {sub && <p className="mt-0.5 break-words text-xs text-gray-500">{sub}</p>}
            </div>
            {pills && <div className="flex flex-wrap items-center gap-1.5">{pills}</div>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? tx('logs:hideDetailsOfLabel', { label }) : tx('logs:showDetailsOfLabel', { label })}
            className="press flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700"><ChevronDown className={cn('h-4 w-4 transition-transform duration-200', open && 'rotate-180')} /></button>
        </div>
      </div>
      {open && <div className="animate-page-in border-t px-3 py-3 sm:px-4 sm:py-4">{children}</div>}
    </article>
  )
}

/** One entry on a vertical timeline: a dot on the left, a card on the right. */
export function Entry({ dot, ...card }: CardProps & { dot: ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0 last:[&>[data-line]]:hidden">
      <span data-line aria-hidden className="absolute bottom-0 left-[15px] top-9 w-px bg-gray-200" />
      <span className="z-[1] mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-white [&_svg]:h-4 [&_svg]:w-4">{dot}</span>
      <CardBody {...card} />
    </li>
  )
}

/** One card in a grid (things someone holds, documents). */
export function GridCard(card: CardProps) {
  return <li className="flex min-w-0"><CardBody {...card} /></li>
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="radiogroup" className="inline-flex rounded-lg border bg-gray-50 p-0.5">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn('press rounded-md px-2.5 py-1 text-xs font-medium transition-colors', value === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** Sums per currency: "1,250 USD · 85,000 MMK". */
export function totals(rows: { cost?: string | number | null; currency?: string | null }[]): string {
  const by = new Map<string, number>()
  for (const r of rows) {
    const n = Number(r.cost)
    if (r.cost == null || r.cost === '' || Number.isNaN(n) || n === 0) continue
    by.set(r.currency || '', (by.get(r.currency || '') ?? 0) + n)
  }
  return by.size ? [...by].map(([c, n]) => formatMoney(n, c || null)).join(' · ') : '-'
}

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).getTime()
export const daysBetween = (from: string, to: string) => Math.max(0, Math.round((day(to) - day(from)) / 86_400_000))
/** "12 days", "5 months", "2 years 3 months". */
export function lengthOf(days: number): string {
  if (days < 60) return tx('common:countDays', { count: days })
  const months = Math.round(days / 30.44)
  if (months < 12) return tx('logs:countMonths', { count: months })
  const y = Math.floor(months / 12), m = months % 12
  return m ? `${tx('logs:countYears', { count: y })} ${tx('logs:countMonths', { count: m })}` : tx('logs:countYears', { count: y })
}
export const byDateDesc = <T,>(rows: T[], key: (r: T) => string) => [...rows].sort((a, b) => key(b).localeCompare(key(a)))
