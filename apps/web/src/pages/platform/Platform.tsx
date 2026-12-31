import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, Boxes, Building, CalendarClock, ChevronRight, FileText, Search, ShieldAlert, Users, Wallet } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import { useAuthStore } from '@/store/auth'
import { day, money } from '@/lib/billing'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { usePlatform } from './shared'
import { cn } from '@/lib/utils'
import WorkspaceDetail from './WorkspaceDetail'
import PaymentsQueue from './PaymentsQueue'
import Pricing from './Pricing'
import NotFound from '@/pages/NotFound'
import PlatformSettings from './PlatformSettings'

export interface PlatformWorkspace {
  id: number; name: string; slug: string; plan: 'free' | 'pro'; stored_plan: string; plan_expires_at: string | null
  in_grace: boolean; status: 'active' | 'archived' | 'suspended' | 'closed'; status_reason: string | null; archived_at: string | null
  /** Closed by its owner: deleted for good at delete_after unless reopened or reactivated. */
  closed_at?: string | null; delete_after?: string | null
  admin_mfa_required: boolean
  is_demo: boolean; created_at: string; owner_email: string | null; users?: number; assets?: number; records?: number
}
interface Overview {
  workspaces: number; pro: number; free: number; in_grace: number; archived: number; suspended: number; closed: number
  renewing_30d: number; pending_payments: number; revenue_this_year: number; currency: string
  price: { amount: number; currency: string }
}

export function WorkspaceBadge({ w }: { w: PlatformWorkspace }) {
  if (w.status === 'suspended') return <Badge variant="destructive">Suspended</Badge>
  if (w.status === 'archived') return <Badge variant="secondary">Archived</Badge>
  if (w.status === 'closed') return <Badge variant="destructive">{w.delete_after ? `Closed · deleted ${new Date(w.delete_after).toLocaleDateString()}` : 'Closed'}</Badge>
  if (w.is_demo) return <Badge variant="outline">Demo</Badge>
  if (w.in_grace) return <Badge variant="warning">Grace</Badge>
  return <Badge variant={w.plan === 'pro' ? 'default' : 'secondary'}>{w.plan === 'pro' ? 'Pro' : 'Free'}</Badge>
}

type Filter = 'all' | 'pro' | 'free' | 'grace' | 'suspended' | 'archived' | 'closed'
const FILTERS: { id: Filter; label: string; match: (w: PlatformWorkspace) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'pro', label: 'Pro', match: (w) => w.plan === 'pro' && !w.is_demo && w.status === 'active' },
  { id: 'free', label: 'Free', match: (w) => w.plan === 'free' && !w.is_demo && w.status === 'active' },
  { id: 'grace', label: 'In grace', match: (w) => w.in_grace },
  { id: 'suspended', label: 'Suspended', match: (w) => w.status === 'suspended' },
  { id: 'archived', label: 'Archived', match: (w) => w.status === 'archived' },
  { id: 'closed', label: 'Closed', match: (w) => w.status === 'closed' },
]
const SORTS = {
  name: { label: 'Name', by: (a: PlatformWorkspace, b: PlatformWorkspace) => a.name.localeCompare(b.name) },
  newest: { label: 'Newest', by: (a: PlatformWorkspace, b: PlatformWorkspace) => b.created_at.localeCompare(a.created_at) },
  renewal: { label: 'Pro ends soonest', by: (a: PlatformWorkspace, b: PlatformWorkspace) => (a.plan_expires_at ?? '9999').localeCompare(b.plan_expires_at ?? '9999') },
  size: { label: 'Most assets', by: (a: PlatformWorkspace, b: PlatformWorkspace) => (b.assets ?? 0) - (a.assets ?? 0) },
} as const
type SortKey = keyof typeof SORTS

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
}
const daysUntil = (iso: string | null) => (iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000) : null)

/** "Pro until" with how long is left, coloured as it gets close. */
export function ProLeft({ w }: { w: PlatformWorkspace }) {
  const left = daysUntil(w.plan_expires_at)
  if (left === null || w.is_demo) return <span className="text-gray-400">—</span>
  const tone = left < 0 ? 'bg-red-50 text-red-700' : left <= 30 ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-700'
  return (
    <span className="flex flex-col">
      <span className="text-gray-700">{day(w.plan_expires_at)}</span>
      <span className={cn('mt-0.5 w-fit rounded-full px-1.5 text-[11px] font-medium', tone)}>{left < 0 ? `ended ${-left}d ago` : `${left}d left`}</span>
    </span>
  )
}

function Kpi({ icon: Icon, label, value, sub, tone, onClick }: { icon: typeof Building; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'warn'; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={cn('rounded-xl border bg-white p-4 text-left shadow-soft', onClick && 'card-hover press', tone === 'warn' && 'border-amber-200 bg-amber-50/40')}>
      <span className="flex items-center gap-2 text-xs font-medium text-gray-500"><Icon className={cn('h-4 w-4', tone === 'warn' ? 'text-amber-600' : 'text-primary')} />{label}</span>
      <span className="mt-1.5 block text-2xl font-semibold tabular-nums text-gray-900">{value}</span>
      {sub && <span className="mt-1 block text-xs text-gray-500">{sub}</span>}
    </Tag>
  )
}

function Workspaces() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<SortKey>('newest')
  const overview = usePlatform<Overview>('/overview')
  const list = usePlatform<PlatformWorkspace[]>('/workspaces')
  const o = overview.data
  const all = list.data ?? []
  const needle = search.trim().toLowerCase()
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, all.filter(f.match).length])) as Record<Filter, number>
  const rows = all.filter(FILTERS.find((f) => f.id === filter)!.match)
    .filter((w) => !needle || [w.name, w.slug, w.owner_email ?? ''].some((v) => v.toLowerCase().includes(needle)))
    .sort(SORTS[sort].by)
  const attention = (o?.pending_payments ?? 0) + (o?.in_grace ?? 0) + (o?.suspended ?? 0)
  const proShare = o && o.pro + o.free ? (o.pro / (o.pro + o.free)) * 100 : 0
  return (
    <div className="space-y-5">
      {o ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi icon={Building} label="Customer workspaces" value={o.pro + o.free}
            sub={<span className="block">
              <span className="flex h-1.5 overflow-hidden rounded-full bg-gray-100"><span className="bg-primary" style={{ width: `${proShare}%` }} /></span>
              <span className="mt-1 flex justify-between"><span>{o.pro} Pro</span><span>{o.free} Free</span></span>
            </span>} />
          <Kpi icon={Wallet} label={`Paid in ${new Date().getFullYear()}`} value={money(o.revenue_this_year, o.currency)} sub={`Pro is ${money(o.price.amount, o.price.currency)} a year`} />
          <Kpi icon={CalendarClock} label="Pro renewing in 30 days" value={o.renewing_30d} sub="Remind them before it ends" onClick={() => { setFilter('pro'); setSort('renewal') }} />
          <Kpi icon={AlertTriangle} label="Needs action" value={attention} tone={attention ? 'warn' : undefined}
            sub={o.pending_payments ? <Link to="/platform/payments" className="font-medium text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{o.pending_payments} slip{o.pending_payments === 1 ? '' : 's'} to review</Link>
              : `${o.in_grace} in grace · ${o.suspended} suspended`}
            onClick={() => setFilter(o.in_grace ? 'grace' : 'suspended')} />
        </div>
      ) : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-gray-100" />)}</div>}

      <section className="overflow-hidden rounded-xl border bg-white shadow-soft">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
          <div role="tablist" aria-label="Filter workspaces" className="flex flex-wrap gap-1">
            {FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0 || f.id === filter).map((f) => (
              <button key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)}
                className={cn('press inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                  filter === f.id ? 'bg-primary text-white' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900')}>
                {f.label}<span className={cn('rounded-full px-1.5 tabular-nums', filter === f.id ? 'bg-white/20' : 'bg-gray-100')}>{counts[f.id]}</span>
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <Input className="h-8 w-56 pl-8 text-sm" placeholder="Name, slug or owner email" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select className="h-8 w-44 text-sm" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>Sort: {v.label}</option>)}
            </Select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-gray-400">
              <tr><th className="px-4 py-2 font-medium">Workspace</th><th className="px-3 py-2 font-medium">Plan</th><th className="px-3 py-2 font-medium">Pro until</th>
                <th className="px-3 py-2 font-medium">Usage</th><th className="px-3 py-2 font-medium">Joined</th><th className="w-8" /></tr>
            </thead>
            <tbody className="divide-y">
              {list.isLoading && [0, 1, 2].map((i) => <tr key={i}><td colSpan={6} className="px-4 py-3"><div className="h-8 animate-pulse rounded bg-gray-100" /></td></tr>)}
              {rows.map((w) => (
                <tr key={w.id} className="group cursor-pointer transition-colors hover:bg-gray-50" onClick={() => navigate(`/platform/workspaces/${w.id}`)}>
                  <td className="px-4 py-2.5">
                    <Link to={`/platform/workspaces/${w.id}`} className="flex min-w-0 items-center gap-3" onClick={(e) => e.stopPropagation()}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-xs font-semibold text-primary">{initials(w.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-gray-900">{w.name}</span>
                        <span className="block truncate text-xs text-gray-500">{w.owner_email ?? 'No owner'} · {w.slug}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2.5"><WorkspaceBadge w={w} /></td>
                  <td className="px-3 py-2.5 text-xs"><ProLeft w={w} /></td>
                  <td className="px-3 py-2.5">
                    <span className="flex gap-3 text-xs text-gray-500">
                      <span title="Users"><Users className="mr-1 inline h-3.5 w-3.5" /><b className="font-medium tabular-nums text-gray-800">{w.users ?? 0}</b></span>
                      <span title="Assets"><Boxes className="mr-1 inline h-3.5 w-3.5" /><b className="font-medium tabular-nums text-gray-800">{w.assets ?? 0}</b></span>
                      <span title="Records"><FileText className="mr-1 inline h-3.5 w-3.5" /><b className="font-medium tabular-nums text-gray-800">{w.records ?? 0}</b></span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-gray-500">{day(w.created_at)}</td>
                  <td className="pr-3"><ChevronRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-500" /></td>
                </tr>
              ))}
              {!list.isLoading && rows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-500">
                  No workspaces match.{(search || filter !== 'all') && <> <button className="font-medium text-primary hover:underline" onClick={() => { setSearch(''); setFilter('all') }}>Clear filters</button></>}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length > 0 && <p className="border-t px-4 py-2 text-xs text-gray-400">{rows.length} of {all.length} workspaces</p>}
      </section>
    </div>
  )
}

/** Keepit staff console: every workspace, payments to review, price and payment details. */
const TITLES: Record<string, [string, string]> = {
  workspaces: ['Workspaces', 'Every customer workspace, its plan and its usage.'],
  payments: ['Payments', 'Slips waiting for review, and every payment so far.'],
  pricing: ['Plans & payment', 'What Keepit Pro costs, what Free includes, and how customers pay.'],
}

export default function Platform() {
  const { tab, id, section } = useParams()
  const user = useAuthStore((s) => s.user)
  const probe = usePlatform<unknown>('/prices', !!user?.is_platform_admin)
  const workspace = usePlatform<unknown>(`/workspaces/${Number(id)}`, !!user?.is_platform_admin && !!id)
  const missing = [404, 422].includes((workspace.error as { response?: { status?: number } } | null)?.response?.status ?? 0)
  if (!user?.is_platform_admin || missing || (tab && !TITLES[tab])) return <NotFound />
  // Your own account settings stay open, so an authenticator can be set up first.
  if (section === 'profile' || section === 'security') return <PlatformSettings section={section} />
  const code = (probe.error as { response?: { data?: { error?: { code?: string } } } } | null)?.response?.data?.error?.code
  const [title, sub] = TITLES[id ? 'workspaces' : tab ?? 'workspaces'] ?? TITLES.workspaces
  return (
    <div className="space-y-5">
      {!section && (
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-primary-soft p-2 text-primary"><Building className="h-5 w-5" /></div>
          <div><h1 className="text-xl font-semibold">{title}</h1><p className="text-sm text-gray-500">{sub}</p></div>
        </div>
      )}
      {probe.error ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <div className="space-y-2">
            <p>{errorMessage(probe.error)}</p>
            {code === 'MFA_SETUP_REQUIRED' && <Link to="/platform/settings/security"><Button size="sm">Set up an authenticator app</Button></Link>}
          </div>
        </div>
      ) : (
        section ? <PlatformSettings section={section} />
          : id ? <WorkspaceDetail id={Number(id)} /> : tab === 'payments' ? <PaymentsQueue /> : tab === 'pricing' ? <Pricing /> : <Workspaces />
      )}
    </div>
  )
}
