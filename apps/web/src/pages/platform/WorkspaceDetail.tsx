import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Ban, CalendarPlus, LifeBuoy, PlayCircle, Undo2 } from 'lucide-react'
import api from '@/lib/api'
import { day, money, STATUS_BADGE, type Payment } from '@/lib/billing'
import { enterSession } from '@/lib/workspaces'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/assets/shared'
import { ReasonDialog, Stat, usePlatform, useRefreshPlatform } from './shared'
import { WorkspaceBadge, type PlatformWorkspace } from './Platform'

interface Detail extends PlatformWorkspace {
  usage: Record<string, number>
  limits: Record<string, number>
  people: { id: number; name: string; email: string; is_admin: boolean; is_active: boolean; invited: boolean; last_login: string | null }[]
  payments: Payment[]
  support_visits: { staff_name: string; reason: string; started_at: string; ended_at: string | null; expires_at: string }[]
  activity: { id: number; action: string; details: string | null; entity_name: string | null; timestamp: string }[]
}
type Dialog = 'extend' | 'until' | 'free' | 'suspend' | 'reactivate' | 'support' | null

export default function WorkspaceDetail({ id }: { id: number }) {
  const { data: w, isLoading } = usePlatform<Detail>(`/workspaces/${id}`)
  const refresh = useRefreshPlatform()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [days, setDays] = useState('30')
  const [until, setUntil] = useState('')
  if (isLoading || !w) return <p className="text-sm text-gray-500">Loading…</p>
  const plan = (body: object) => api.post(`/platform/workspaces/${id}/plan`, body).then(refresh)
  const status = (s: string, reason: string) => api.post(`/platform/workspaces/${id}/status`, { status: s, reason }).then(refresh)

  return (
    <div className="space-y-5">
      <Link to="/platform" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft className="h-4 w-4" />All workspaces</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold">{w.name} <WorkspaceBadge w={w} /></h2>
          <p className="text-sm text-gray-500">
            {w.slug} · owner {w.owner_email ?? 'none'} · joined {day(w.created_at)}
            {w.plan_expires_at && ` · Pro ${new Date(w.plan_expires_at) > new Date() ? 'until' : 'ended'} ${day(w.plan_expires_at)}`}
          </p>
          {w.status_reason && <p className="mt-1 text-sm text-red-600">{w.status_reason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setDialog('support')}><LifeBuoy className="mr-1.5 h-4 w-4" />Open as support</Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('extend')}><CalendarPlus className="mr-1.5 h-4 w-4" />Extend Pro</Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('until')}>Pro until…</Button>
          {w.stored_plan === 'pro' && <Button size="sm" variant="outline" onClick={() => setDialog('free')}><Undo2 className="mr-1.5 h-4 w-4" />End Pro</Button>}
          {!w.is_demo && (w.status === 'suspended' || w.status === 'closed'
            ? <Button size="sm" variant="outline" onClick={() => setDialog('reactivate')}><PlayCircle className="mr-1.5 h-4 w-4" />Reactivate</Button>
            : <Button size="sm" variant="destructive" onClick={() => setDialog('suspend')}><Ban className="mr-1.5 h-4 w-4" />Suspend</Button>)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {Object.entries(w.usage).map(([k, v]) => <Stat key={k} label={`${k.replace('_', ' ')} (Free: ${w.limits[k]})`} value={v} tone={v > w.limits[k] ? 'warn' : undefined} />)}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">People</h3>
          <ul className="divide-y rounded-lg border text-sm">
            {w.people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-medium">{p.name}</span><span className="text-gray-500">{p.email}</span>
                {p.is_admin && <Badge variant="secondary">Admin</Badge>}
                {p.invited && <Badge variant="warning">Invited</Badge>}
                {!p.is_active && <Badge variant="destructive">Off</Badge>}
                <span className="ml-auto text-xs text-gray-400">{p.last_login ? `Last in ${day(p.last_login)}` : 'Never signed in'}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Payments</h3>
          {w.payments.length === 0 ? <p className="text-sm text-gray-500">None yet.</p> : (
            <ul className="divide-y rounded-lg border text-sm">
              {w.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="text-gray-500">{day(p.created_at)}</span><span className="font-medium tabular-nums">{money(p.amount, p.currency)}</span>
                  <span className="text-gray-500">{p.method_label}</span><Badge variant={STATUS_BADGE[p.status].variant}>{STATUS_BADGE[p.status].label}</Badge>
                  {p.receipt_number && <span className="ml-auto text-xs text-gray-400">{p.receipt_number}</span>}
                </li>
              ))}
            </ul>
          )}
          <h3 className="pt-3 text-sm font-semibold">Support visits</h3>
          {w.support_visits.length === 0 ? <p className="text-sm text-gray-500">None.</p> : (
            <ul className="divide-y rounded-lg border text-sm">
              {w.support_visits.map((v, i) => (
                <li key={i} className="px-3 py-2"><span className="font-medium">{v.staff_name}</span> <span className="text-gray-500">· {new Date(v.started_at).toLocaleString()}</span><p className="text-gray-600">{v.reason}</p></li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Recent activity</h3>
        <ul className="divide-y rounded-lg border text-sm">
          {w.activity.map((a) => (
            <li key={a.id} className="flex gap-3 px-3 py-2">
              <span className="w-40 shrink-0 text-xs text-gray-400">{new Date(a.timestamp).toLocaleString()}</span>
              <span className="font-mono text-xs text-gray-500">{a.action}</span>
              <span className="min-w-0 flex-1 truncate text-gray-600">{a.details ?? a.entity_name}</span>
            </li>
          ))}
        </ul>
      </section>

      {dialog === 'support' && (
        <ReasonDialog title={`Open ${w.name} as Keepit support`} action="Open workspace" minLength={10} label="Why do you need to open it?"
          hint="At least 10 characters. Shown to the customer in their activity log. The visit ends after 2 hours."
          subtitle="You will have full admin access. Everything you do is logged in their workspace."
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => enterSession((await api.post(`/platform/workspaces/${id}/access`, { reason })).data.access_token, '/dashboard')} />
      )}
      {dialog === 'extend' && (
        <ReasonDialog title="Extend Keepit Pro" action="Extend" onClose={() => setDialog(null)} onSubmit={(reason) => plan({ action: 'extend', days: Number(days), reason })}>
          <Field label="Days to add"><Input type="number" min={1} max={3660} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        </ReasonDialog>
      )}
      {dialog === 'until' && (
        <ReasonDialog title="Pro until a date" action="Save" onClose={() => setDialog(null)} onSubmit={(reason) => plan({ action: 'until', until: `${until}T23:59:59+06:30`, reason })}>
          <Field label="Pro until" required><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
        </ReasonDialog>
      )}
      {dialog === 'free' && <ReasonDialog title="End Pro now" subtitle="The workspace moves to the Free plan at once." action="End Pro" danger onClose={() => setDialog(null)} onSubmit={(reason) => plan({ action: 'end', reason })} />}
      {dialog === 'suspend' && <ReasonDialog title={`Suspend ${w.name}`} subtitle="Nobody in the workspace can use it until you reactivate it. Data is kept." action="Suspend" danger onClose={() => setDialog(null)} onSubmit={(reason) => status('suspended', reason)} />}
      {dialog === 'reactivate' && <ReasonDialog title={`Reactivate ${w.name}`} subtitle={w.status === 'closed' ? 'Its owner closed it. Reactivating cancels the deletion and opens it for everyone again.' : undefined} action="Reactivate" onClose={() => setDialog(null)} onSubmit={(reason) => status('active', reason)} />}
    </div>
  )
}
