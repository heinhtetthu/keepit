import { tx, said } from '@/i18n'
import { writeDate } from '@workspace/core'
import { AlertTriangle, Check, Lock, Sparkles } from 'lucide-react'
import { usePlan, type PlanLimit } from '@/lib/plan'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { day } from '@/lib/billing'
import BillingSection from '@/components/billing/BillingSection'

const LIMIT_NAMES: Record<PlanLimit, string> = { users: tx('common:users'), assets: tx('common:assets'), records: tx('common:records'), record_types: tx('common:recordTypes2'), documents: tx('common:documents') }

/** Settings > Plan: the workspace's plan, what Free allows and what is used, and what Pro adds. */
export default function PlanSettings() {
  const { data, isLoading } = usePlan()
  if (isLoading || !data) return <p className="text-sm text-gray-500">{tx('common:loading')}</p>
  const pro = data.plan === 'pro'
  const until = data.expires_at ? writeDate(new Date(data.expires_at)) : null
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border p-4 xl:flex-row xl:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{data.workspace.name}</p>
          <p className="mt-0.5 flex items-center gap-2 text-lg font-semibold">
            {pro ? tx('billing:keepitPro') : tx('billing:freePlan')}
            <Badge variant={pro ? 'default' : 'secondary'}>{pro ? tx('common:pro') : tx('billing:free')}</Badge>
          </p>
          <p className="text-sm text-gray-500">
            {data.is_demo ? tx('billing:demoHasEverything')
              : data.in_grace ? tx('billing:graceUntil', { until, day: day(data.grace_ends_at) })
              : pro ? (until ? tx('billing:proUntilRenew', { until }) : tx('billing:noEndDate'))
              : data.stored_plan === 'pro' ? tx('billing:proYearEnded')
              : tx('billing:tryKeepit')}
          </p>
        </div>
        {!pro && (
          <div className="rounded-lg bg-primary-soft p-3 text-sm xl:max-w-xs">
            <p className="flex items-center gap-1.5 font-medium text-primary"><Sparkles className="h-4 w-4" />{tx('billing:keepitProUnlocksEverything')}</p>
            <p className="mt-1 text-xs text-gray-600">{tx('billing:payWithOneOfTheMethods')}</p>
          </div>
        )}
        {data.in_grace && <AlertTriangle className="h-6 w-6 shrink-0 text-amber-500" />}
      </div>

      {!data.is_demo && <BillingSection headline={pro && !data.in_grace ? tx('billing:renewKeepitPro') : tx('billing:payForKeepitPro')} />}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{tx('billing:usage')}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(LIMIT_NAMES) as PlanLimit[]).map((k) => {
            const used = data.usage[k]
            const cap = data.limits?.[k]
            const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0
            return (
              <div key={k} className="rounded-lg border p-3">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium">{LIMIT_NAMES[k]}</span>
                  <span className={cn('tabular-nums', cap && used > cap ? 'text-red-600' : cap && used >= cap ? 'text-amber-600' : 'text-gray-500')}>{cap ? tx('billing:usedOfCap', { used, cap }) : used}</span>
                </div>
                {cap ? (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
                    <div className={cn('h-full rounded-full', cap && used > cap ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
                  </div>
                ) : <p className="mt-1 text-xs text-gray-400">{tx('billing:unlimited')}</p>}
              </div>
            )
          })}
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{tx('billing:features')}</h3>
        <ul className="divide-y rounded-lg border">
          {Object.entries(data.feature_labels).map(([k, label]) => {
            const on = data.features[k as keyof typeof data.features]
            return (
              <li key={k} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                {on ? <Check className="h-4 w-4 text-green-600" /> : <Lock className="h-4 w-4 text-gray-400" />}
                <span className={on ? '' : 'text-gray-500'}>{said(label)}</span>
                {!on && <Badge variant="secondary" className="ml-auto">{tx('common:pro')}</Badge>}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
