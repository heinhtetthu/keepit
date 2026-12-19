import { AlertTriangle, Check, Lock, Sparkles } from 'lucide-react'
import { usePlan, type PlanLimit } from '@/lib/plan'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { day } from '@/lib/billing'
import BillingSection from '@/components/billing/BillingSection'

const LIMIT_NAMES: Record<PlanLimit, string> = { users: 'Users', assets: 'Assets', records: 'Records', record_types: 'Record types', documents: 'Documents' }

/** Settings > Plan: the workspace's plan, what Free allows and what is used, and what Pro adds. */
export default function PlanSettings() {
  const { data, isLoading } = usePlan()
  if (isLoading || !data) return <p className="text-sm text-gray-500">Loading…</p>
  const pro = data.plan === 'pro'
  const until = data.expires_at ? new Date(data.expires_at).toLocaleDateString() : null
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border p-4 xl:flex-row xl:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{data.workspace.name}</p>
          <p className="mt-0.5 flex items-center gap-2 text-lg font-semibold">
            {pro ? 'Keepit Pro' : 'Free plan'}
            <Badge variant={pro ? 'default' : 'secondary'}>{pro ? 'Pro' : 'Free'}</Badge>
          </p>
          <p className="text-sm text-gray-500">
            {data.is_demo ? 'The demo workspace always has every feature.'
              : data.in_grace ? `Pro ended on ${until}. Everything keeps working until ${day(data.grace_ends_at)}; renew before then.`
              : pro ? (until ? `Pro until ${until}. You can renew any time; a renewal adds a year from that date.` : 'No end date.')
              : data.stored_plan === 'pro' ? 'Your Pro year has ended. Renew to unlock everything again; nothing was deleted.'
              : 'Try Keepit with a small team. Upgrade for everything.'}
          </p>
        </div>
        {!pro && (
          <div className="rounded-lg bg-primary-soft p-3 text-sm xl:max-w-xs">
            <p className="flex items-center gap-1.5 font-medium text-primary"><Sparkles className="h-4 w-4" />Keepit Pro unlocks everything</p>
            <p className="mt-1 text-xs text-gray-600">Pay with one of the methods below, then upload the slip. Pro turns on once Keepit checks it.</p>
          </div>
        )}
        {data.in_grace && <AlertTriangle className="h-6 w-6 shrink-0 text-amber-500" />}
      </div>

      {!data.is_demo && <BillingSection headline={pro && !data.in_grace ? 'Renew Keepit Pro' : 'Pay for Keepit Pro'} />}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Usage</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(LIMIT_NAMES) as PlanLimit[]).map((k) => {
            const used = data.usage[k]
            const cap = data.limits?.[k]
            const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0
            return (
              <div key={k} className="rounded-lg border p-3">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium">{LIMIT_NAMES[k]}</span>
                  <span className={cn('tabular-nums', cap && used > cap ? 'text-red-600' : cap && used >= cap ? 'text-amber-600' : 'text-gray-500')}>{used}{cap ? ` of ${cap}` : ''}</span>
                </div>
                {cap ? (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
                    <div className={cn('h-full rounded-full', cap && used > cap ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
                  </div>
                ) : <p className="mt-1 text-xs text-gray-400">Unlimited</p>}
              </div>
            )
          })}
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Features</h3>
        <ul className="divide-y rounded-lg border">
          {Object.entries(data.feature_labels).map(([k, label]) => {
            const on = data.features[k as keyof typeof data.features]
            return (
              <li key={k} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                {on ? <Check className="h-4 w-4 text-green-600" /> : <Lock className="h-4 w-4 text-gray-400" />}
                <span className={on ? '' : 'text-gray-500'}>{label}</span>
                {!on && <Badge variant="secondary" className="ml-auto">Pro</Badge>}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
