import { tx, said } from '@/i18n'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowRight, Bot, CheckCircle2, ChevronDown, CircleSlash, Cog, Database, HardDrive, KeyRound, Mail,
  RefreshCw, Send, ShieldCheck, Sparkles, XCircle,
} from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Status = 'ok' | 'warn' | 'fail' | 'off'
interface Check { key: string; label: string; status: Status; detail: string; hint: string | null; link: string | null }
interface Checks { overall: Status; checked_at: string; checks: Check[] }

export const LOOK: Record<Status, { icon: typeof CheckCircle2; tone: string; bg: string; ring: string; word: string }> = {
  ok: { icon: CheckCircle2, tone: 'text-green-600', bg: 'bg-green-50', ring: 'border-green-200', word: tx('settings:working') },
  warn: { icon: AlertTriangle, tone: 'text-amber-600', bg: 'bg-amber-50', ring: 'border-amber-200', word: tx('common:needsAttention') },
  fail: { icon: XCircle, tone: 'text-red-600', bg: 'bg-red-50', ring: 'border-red-200', word: tx('settings:notWorking') },
  off: { icon: CircleSlash, tone: 'text-gray-400', bg: 'bg-gray-50', ring: 'border-gray-200', word: tx('common:off') },
}
const ICONS: Record<string, typeof Database> = {
  database: Database, backups: HardDrive, worker: Cog, email: Mail, telegram: Send, sso: KeyRound, ai: Sparkles, mfa: ShieldCheck,
}
const FILTERS = [
  { id: 'all', label: tx('common:all'), match: (_: Status) => true },
  { id: 'attention', label: tx('common:needsAttention'), match: (s: Status) => s === 'warn' || s === 'fail' },
  { id: 'ok', label: tx('settings:working'), match: (s: Status) => s === 'ok' },
  { id: 'off', label: tx('common:off'), match: (s: Status) => s === 'off' },
] as const
type FilterId = typeof FILTERS[number]['id']

export function ago(iso: string | null | undefined): string {
  if (!iso) return tx('settings:never')
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return tx('settings:justNow')
  if (s < 3600) return tx('settings:valueMinAgo', { value: Math.round(s / 60) })
  if (s < 172_800) return tx('settings:hoursAgo', { value: Math.round(s / 3600) })
  return tx('settings:valueDaysAgo', { value: Math.round(s / 86_400) })
}

/** Share of the checks that are working, as a ring. Off features don't count against it. */
function Score({ checks }: { checks: Check[] }) {
  const counted = checks.filter((c) => c.status !== 'off')
  const ok = counted.filter((c) => c.status === 'ok').length
  const pct = counted.length ? ok / counted.length : 1
  const bad = counted.some((c) => c.status === 'fail')
  const r = 26, len = 2 * Math.PI * r
  return (
    <div className="relative h-16 w-16 shrink-0" role="img" aria-label={tx('settings:okOfCountChecksWorking', { ok, count: counted.length })}>
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" className="stroke-gray-100" />
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - pct)}
          className={cn('transition-all duration-700', pct === 1 ? 'stroke-green-500' : bad ? 'stroke-red-500' : 'stroke-amber-500')} />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-base font-semibold tabular-nums text-gray-900">{ok}/{counted.length}</span>
      </span>
    </div>
  )
}

function CheckCard({ c }: { c: Check }) {
  const [open, setOpen] = useState(c.status === 'fail')
  const look = LOOK[c.status]
  const Icon = ICONS[c.key] ?? Bot
  const more = Boolean(c.hint || c.link)
  return (
    <li className={cn('animate-pop-in rounded-xl border bg-white text-sm shadow-soft transition-colors', look.ring)}>
      <button type="button" onClick={() => more && setOpen((v) => !v)} aria-expanded={more ? open : undefined}
        className={cn('flex w-full items-start gap-3 p-3 text-left', more && 'cursor-pointer')}>
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', look.bg, look.tone)}><Icon className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-gray-900">{said(c.label)}</span>
            <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', look.bg, look.tone)}>
              <look.icon className="h-3 w-3" />{look.word}
            </span>
          </span>
          <span className="mt-0.5 block text-xs leading-relaxed text-gray-600">{said(c.detail)}</span>
        </span>
        {more && <ChevronDown className={cn('mt-1 h-4 w-4 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />}
      </button>
      {more && open && (
        <div className="animate-page-in border-t px-3 py-2.5">
          {c.hint && <p className="text-xs leading-relaxed text-gray-600"><span className="font-medium text-gray-900">{tx('settings:whatToDo')}{' '}</span>{said(c.hint)}</p>}
          {c.link && (
            <Link to={c.link} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              {tx('settings:openSettings')}{' '}<ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}
    </li>
  )
}

/** System health at a glance: database, backups, worker, email, Telegram, sign-in, AI and admin 2FA. */
export default function SystemChecks() {
  const { data, isFetching, refetch, error, dataUpdatedAt } = useQuery<Checks>({
    queryKey: ['system-checks'], queryFn: async () => (await api.get('/operations/checks')).data, refetchInterval: 60_000,
  })
  const [filter, setFilter] = useState<FilterId>('all')
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  const checks = data?.checks ?? []
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, checks.filter((c) => f.match(c.status)).length])) as Record<FilterId, number>
  const shown = checks.filter((c) => FILTERS.find((f) => f.id === filter)!.match(c.status))
    .sort((a, b) => ['fail', 'warn', 'ok', 'off'].indexOf(a.status) - ['fail', 'warn', 'ok', 'off'].indexOf(b.status))
  const next = Math.max(0, 60 - Math.round((Date.now() - dataUpdatedAt) / 1000))
  const headline = !data ? tx('settings:checking') : data.overall === 'ok' ? tx('settings:everythingIsWorking')
    : data.overall === 'off' ? tx('settings:workingSomeFeaturesAreOff') : counts.attention === 1 ? tx('settings:oneThingNeedsAttention') : tx('settings:attentionThingsNeedAttention', { attention: counts.attention })
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-white p-4 shadow-soft">
        {data ? <Score checks={checks} /> : <div className="h-16 w-16 animate-pulse rounded-full bg-gray-100" />}
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-base font-semibold text-gray-900">{headline}</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            {data ? <>{tx('settings:checkedAgoNextCheckInNext', { ago: ago(data.checked_at), next })}</> : tx('settings:runningTheChecks')}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={cn('h-3.5 w-3.5 sm:mr-1.5', isFetching && 'animate-spin')} /><span className="max-sm:sr-only">{tx('settings:checkAgain')}</span>
        </Button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{tx('settings:couldNotRunTheChecks')}</p>}
      {data && (
        <div role="tablist" aria-label={tx('settings:filterChecks')} className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} disabled={!counts[f.id] && f.id !== 'all'}
              className={cn('press inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-40',
                filter === f.id ? 'border-primary bg-primary text-white' : 'bg-white text-gray-600 hover:text-gray-900')}>
              {f.label}<span className={cn('rounded-full px-1.5 tabular-nums', filter === f.id ? 'bg-white/20' : 'bg-gray-100')}>{counts[f.id]}</span>
            </button>
          ))}
        </div>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.map((c) => <CheckCard key={c.key} c={c} />)}
      </ul>
      {data && !shown.length && <p className="rounded-lg border border-dashed p-4 text-center text-sm text-gray-500">{tx('settings:nothingHere')}</p>}
    </section>
  )
}
