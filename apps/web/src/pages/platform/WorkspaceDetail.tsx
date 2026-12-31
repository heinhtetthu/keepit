import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Ban, Boxes, CalendarDays, CalendarPlus, FileArchive, FileText, FolderTree, History, LifeBuoy, Mail, PlayCircle,
  Search, ShieldCheck, ShieldOff, Undo2, Users, Wallet,
} from 'lucide-react'
import RowMenu from '@/components/ui/menu'
import { cn } from '@/lib/utils'
import api from '@/lib/api'
import { day, money, STATUS_BADGE, type Payment } from '@/lib/billing'
import { enterSession } from '@/lib/workspaces'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/assets/shared'
import { ItemUnavailable } from '@/pages/NotFound'
import { ReasonDialog, usePlatform, useRefreshPlatform } from './shared'
import { initials, WorkspaceBadge, type PlatformWorkspace } from './Platform'

const Empty = ({ text }: { text: string }) => <p className="px-4 py-8 text-center text-sm text-gray-500">{text}</p>

interface Detail extends PlatformWorkspace {
  usage: Record<string, number>
  limits: Record<string, number>
  people: { id: number; name: string; email: string; is_admin: boolean; is_active: boolean; invited: boolean; mfa: boolean; last_login: string | null }[]
  server_requires_admin_mfa: boolean
  payments: Payment[]
  support_visits: { staff_name: string; reason: string; started_at: string; ended_at: string | null; expires_at: string }[]
  activity: { id: number; action: string; details: string | null; entity_name: string | null; timestamp: string }[]
}
type Dialog = 'extend' | 'until' | 'free' | 'suspend' | 'reactivate' | 'support' | 'mfa' | null

const USAGE_ICONS: Record<string, typeof Users> = { users: Users, assets: Boxes, records: FileText, record_types: FolderTree, documents: FileArchive }
type Tab = 'people' | 'payments' | 'support' | 'activity'

function UsageMeter({ k, used, limit, pro }: { k: string; used: number; limit: number; pro: boolean }) {
  const Icon = USAGE_ICONS[k] ?? Boxes
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0
  const over = !pro && used > limit
  return (
    <div className={cn('rounded-xl border bg-white p-3 shadow-soft', over && 'border-amber-200 bg-amber-50/40')}>
      <span className="flex items-center gap-1.5 text-xs font-medium capitalize text-gray-500"><Icon className="h-3.5 w-3.5 text-primary" />{k.replace('_', ' ')}</span>
      <span className="mt-1 block text-xl font-semibold tabular-nums text-gray-900">{used.toLocaleString()}</span>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-gray-100">
        <span className={cn('block h-full rounded-full', pro ? 'bg-primary/40' : over ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${pro ? 100 : pct}%` }} />
      </span>
      <span className="mt-1 block text-[11px] text-gray-400">{pro ? `Unlimited on Pro (Free allows ${limit})` : `${over ? 'Over the' : 'Of the'} Free limit of ${limit}`}</span>
    </div>
  )
}

export default function WorkspaceDetail({ id }: { id: number }) {
  const { data: w, isLoading, error, refetch } = usePlatform<Detail>(`/workspaces/${id}`)
  const refresh = useRefreshPlatform()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [days, setDays] = useState('30')
  const [until, setUntil] = useState('')
  const [tab, setTab] = useState<Tab>('people')
  const [activityQ, setActivityQ] = useState('')
  if (error && !w) return <ItemUnavailable error={error} onRetry={refetch} />
  if (isLoading || !w) return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-gray-100" />)}</div>
  const plan = (body: object) => api.post(`/platform/workspaces/${id}/plan`, body).then(refresh)
  const status = (s: string, reason: string) => api.post(`/platform/workspaces/${id}/status`, { status: s, reason }).then(refresh)
  const mfaOn = w.server_requires_admin_mfa && w.admin_mfa_required
  const noMfa = w.people.filter((p) => p.is_admin && p.is_active && !p.invited && !p.mfa).length
  const isPro = w.plan === 'pro'
  const left = w.plan_expires_at ? Math.ceil((new Date(w.plan_expires_at).getTime() - Date.now()) / 86_400_000) : null
  const activity = w.activity.filter((a) => !activityQ.trim() || `${a.action} ${a.details ?? ''} ${a.entity_name ?? ''}`.toLowerCase().includes(activityQ.trim().toLowerCase()))
  const tabs: { id: Tab; label: string; count: number; icon: typeof Users }[] = [
    { id: 'people', label: 'Admins', count: w.people.length, icon: Users },
    { id: 'payments', label: 'Payments', count: w.payments.length, icon: Wallet },
    { id: 'support', label: 'Support visits', count: w.support_visits.length, icon: LifeBuoy },
    { id: 'activity', label: 'Activity', count: w.activity.length, icon: History },
  ]
  return (
    <div className="space-y-5">
      <Link to="/platform" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft className="h-4 w-4" />All workspaces</Link>

      <section className="rounded-xl border bg-white p-4 shadow-soft">
        <div className="flex flex-wrap items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-base font-semibold text-primary">{initials(w.name)}</span>
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900">{w.name} <WorkspaceBadge w={w} /></h2>
            <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-gray-600">
              <span className="rounded-md bg-gray-100 px-2 py-0.5 font-mono">{w.slug}</span>
              <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5"><Mail className="h-3 w-3" />{w.owner_email ?? 'No owner'}</span>
              <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5"><CalendarDays className="h-3 w-3" />Joined {day(w.created_at)}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setDialog('support')}><LifeBuoy className="mr-1.5 h-4 w-4" />Open as support</Button>
            <Button size="sm" variant="outline" onClick={() => setDialog('extend')}><CalendarPlus className="mr-1.5 h-4 w-4" />Extend Pro</Button>
            <RowMenu label="More actions" items={[
              { label: 'Pro until a date…', icon: <CalendarDays className="h-4 w-4" />, onSelect: () => setDialog('until') },
              { label: 'End Pro now', icon: <Undo2 className="h-4 w-4" />, onSelect: () => setDialog('free'), hidden: w.stored_plan !== 'pro' },
              { label: 'Reactivate', icon: <PlayCircle className="h-4 w-4" />, onSelect: () => setDialog('reactivate'), hidden: w.is_demo || !(w.status === 'suspended' || w.status === 'closed'), divider: true },
              { label: 'Suspend workspace', icon: <Ban className="h-4 w-4" />, onSelect: () => setDialog('suspend'), danger: true, hidden: w.is_demo || w.status === 'suspended' || w.status === 'closed', divider: true },
            ]} />
          </div>
        </div>
        {w.status_reason && <p className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 p-2.5 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{w.status_reason}</p>}
        {!w.is_demo && (
          <div className="mt-4 rounded-lg bg-gray-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-gray-900">{isPro ? 'Keepit Pro' : 'Free plan'}{w.in_grace && ' · in grace period'}</span>
              <span className="text-xs text-gray-500">
                {w.plan_expires_at ? (left! >= 0 ? `Pro until ${day(w.plan_expires_at)} · ${left} days left` : `Pro ended ${day(w.plan_expires_at)}`) : 'Never paid for Pro'}
              </span>
            </div>
            {w.plan_expires_at && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-200">
                <div className={cn('h-full rounded-full', left! < 0 ? 'bg-red-400' : left! <= 30 ? 'bg-amber-500' : 'bg-green-500')} style={{ width: `${Math.max(3, Math.min(100, ((left ?? 0) / 365) * 100))}%` }} />
              </div>
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 p-3">
          {mfaOn ? <ShieldCheck className="h-5 w-5 shrink-0 text-green-600" /> : <ShieldOff className="h-5 w-5 shrink-0 text-gray-400" />}
          <div className="min-w-0 flex-1 max-sm:basis-[70%]">
            <p className="text-sm font-medium text-gray-900">{mfaOn ? 'Admins must use an authenticator app' : 'Authenticator app is optional for admins'}</p>
            <p className="text-xs text-gray-500">
              {!w.server_requires_admin_mfa ? 'This server does not require one in any workspace.'
                : noMfa === 0 ? 'Every admin who has joined has one.'
                : `${noMfa} ${noMfa === 1 ? 'admin has' : 'admins have'} none${mfaOn ? ' and cannot sign in with a password' : ''}.`}
            </p>
          </div>
          {w.server_requires_admin_mfa && <Button size="sm" variant="outline" onClick={() => setDialog('mfa')}>{mfaOn ? 'Turn off' : 'Require'}</Button>}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {Object.entries(w.usage).map(([k, v]) => <UsageMeter key={k} k={k} used={v} limit={w.limits[k]} pro={isPro || w.is_demo} />)}
      </div>

      <section className="overflow-hidden rounded-xl border bg-white shadow-soft">
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b px-2">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={cn('-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm transition-colors',
                tab === t.id ? 'border-primary font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-900')}>
              <t.icon className="h-4 w-4" />{t.label}<span className="rounded-full bg-gray-100 px-1.5 text-xs tabular-nums text-gray-600">{t.count}</span>
            </button>
          ))}
        </div>
        <div key={tab} className="animate-page-in">
          {tab === 'people' && (w.people.length === 0 ? <Empty text="No admins." /> : (
            <ul className="divide-y text-sm">
              {w.people.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-600">{initials(p.name)}</span>
                  <span className="min-w-0 flex-1 max-sm:basis-[70%]"><span className="block font-medium text-gray-900">{p.name}</span><span className="block text-xs text-gray-500">{p.email}</span></span>
                  {p.is_admin && <Badge variant="secondary">Admin</Badge>}
                  {p.mfa && <Badge variant="outline">Authenticator</Badge>}
                  {p.invited && <Badge variant="warning">Invited</Badge>}
                  {!p.is_active && <Badge variant="destructive">Off</Badge>}
                  <span className="w-36 text-right text-xs text-gray-400">{p.last_login ? `Last in ${day(p.last_login)}` : 'Never signed in'}</span>
                </li>
              ))}
            </ul>
          ))}
          {tab === 'payments' && (w.payments.length === 0 ? <Empty text="No payments yet." /> : (
            <ul className="divide-y text-sm">
              {w.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <span className="w-28 text-xs text-gray-500">{day(p.created_at)}</span>
                  <span className="font-semibold tabular-nums text-gray-900">{money(p.amount, p.currency)}</span>
                  <span className="text-gray-500">{p.method_label}</span>
                  <Badge variant={STATUS_BADGE[p.status].variant}>{STATUS_BADGE[p.status].label}</Badge>
                  {p.receipt_number && <span className="ml-auto font-mono text-xs text-gray-400">{p.receipt_number}</span>}
                </li>
              ))}
            </ul>
          ))}
          {tab === 'support' && (w.support_visits.length === 0 ? <Empty text="Keepit staff have not opened this workspace." /> : (
            <ul className="divide-y text-sm">
              {w.support_visits.map((v, i) => (
                <li key={i} className="px-4 py-2.5">
                  <span className="flex flex-wrap items-center gap-2"><span className="font-medium text-gray-900">{v.staff_name}</span>
                    <span className="text-xs text-gray-500">{new Date(v.started_at).toLocaleString()}</span>
                    {!v.ended_at && new Date(v.expires_at) > new Date() && <Badge variant="warning">In progress</Badge>}</span>
                  <p className="mt-0.5 text-gray-600">{v.reason}</p>
                </li>
              ))}
            </ul>
          ))}
          {tab === 'activity' && (
            <div>
              <div className="border-b px-4 py-2">
                <div className="relative max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                  <Input className="h-8 pl-8 text-sm" placeholder="Filter activity" value={activityQ} onChange={(e) => setActivityQ(e.target.value)} />
                </div>
              </div>
              {activity.length === 0 ? <Empty text="Nothing matches." /> : (
                <ol className="relative space-y-0 px-4 py-3">
                  {activity.map((a) => (
                    <li key={a.id} className="relative flex gap-3 pb-3 pl-5 before:absolute before:left-[5px] before:top-2 before:h-full before:w-px before:bg-gray-200 last:before:hidden">
                      <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-white bg-primary ring-1 ring-gray-200" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-gray-800">{a.details ?? a.entity_name ?? a.action}</span>
                        <span className="text-xs text-gray-400"><span className="font-mono">{a.action}</span> · {new Date(a.timestamp).toLocaleString()}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </section>

      {dialog === 'support' && (
        <ReasonDialog title={`Open ${w.name} as Keepit support`} action="Open workspace" minLength={10} label="Why do you need to open it?"
          hint="At least 10 characters. Shown to the customer in their activity log. The visit ends after 2 hours."
          subtitle="You will have full admin access. Everything you do is logged in their workspace."
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => enterSession((await api.post(`/platform/workspaces/${id}/access`, { reason })).data.access_token, '/dashboard')} />
      )}
      {dialog === 'mfa' && (
        <ReasonDialog title={mfaOn ? `Stop requiring an authenticator in ${w.name}` : `Require an authenticator in ${w.name}`}
          action={mfaOn ? 'Turn off' : 'Require'} danger={mfaOn || noMfa > 0} onClose={() => setDialog(null)}
          onSubmit={(reason) => api.post(`/platform/workspaces/${id}/admin-mfa`, { required: !mfaOn, reason }).then(refresh)}>
          <p className="text-sm text-gray-600">
            {mfaOn ? 'Admins can then sign in with only their password. Anyone who already uses an authenticator keeps it.'
            : noMfa > 0 ? `${noMfa} ${noMfa === 1 ? 'admin has' : 'admins have'} no authenticator and will not be able to sign in with a password.` : 'Every admin who has joined already has one.'}
          </p>
        </ReasonDialog>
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
