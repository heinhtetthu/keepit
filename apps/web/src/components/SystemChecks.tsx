import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, CircleSlash, RefreshCw, XCircle } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Status = 'ok' | 'warn' | 'fail' | 'off'
interface Check { key: string; label: string; status: Status; detail: string; hint: string | null; link: string | null }

const LOOK: Record<Status, { icon: typeof CheckCircle2; tone: string; ring: string; word: string }> = {
  ok: { icon: CheckCircle2, tone: 'text-green-600', ring: 'border-green-200', word: 'Working' },
  warn: { icon: AlertTriangle, tone: 'text-amber-600', ring: 'border-amber-200', word: 'Needs attention' },
  fail: { icon: XCircle, tone: 'text-red-600', ring: 'border-red-200', word: 'Not working' },
  off: { icon: CircleSlash, tone: 'text-gray-400', ring: '', word: 'Off' },
}

/** System health at a glance: database, backups, worker, email, Telegram, sign-in, AI and admin 2FA. */
export default function SystemChecks() {
  const { data, isFetching, refetch, error } = useQuery<{ overall: Status; checked_at: string; checks: Check[] }>({
    queryKey: ['system-checks'], queryFn: async () => (await api.get('/operations/checks')).data, refetchInterval: 60_000,
  })
  const overall = data ? LOOK[data.overall] : null
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        {overall && <overall.icon className={cn('h-5 w-5', overall.tone)} />}
        <h2 className="text-base font-semibold text-gray-900">{!data ? 'Checking…' : data.overall === 'ok' ? 'Everything is working' : data.overall === 'off' ? 'Working, some features are off' : 'Some things need attention'}</h2>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => refetch()} disabled={isFetching}><RefreshCw className={cn('h-3.5 w-3.5 sm:mr-1.5', isFetching && 'animate-spin')} /><span className="hidden sm:inline">Check again</span></Button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Could not run the checks.</p>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {(data?.checks ?? []).map((c) => {
          const look = LOOK[c.status]
          const body = (
            <>
              <div className="flex items-center gap-2">
                <look.icon className={cn('h-4 w-4 shrink-0', look.tone)} />
                <span className="font-medium text-gray-900">{c.label}</span>
                <span className={cn('ml-auto text-xs', look.tone)}>{look.word}</span>
              </div>
              <p className="mt-1 text-xs text-gray-600">{c.detail}</p>
              {c.hint && <p className="mt-1 text-xs text-gray-400">{c.hint}</p>}
            </>
          )
          return c.link
            ? <Link key={c.key} to={c.link} className={cn('card-hover block rounded-xl border bg-white p-3 text-sm', look.ring)}>{body}</Link>
            : <div key={c.key} className={cn('rounded-xl border bg-white p-3 text-sm', look.ring)}>{body}</div>
        })}
      </div>
      {data && <p className="text-[11px] text-gray-400">Checked {new Date(data.checked_at).toLocaleTimeString()}. Refreshes every minute.</p>}
    </section>
  )
}
