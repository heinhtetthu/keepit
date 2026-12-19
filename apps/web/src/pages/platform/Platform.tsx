import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Building, ShieldAlert } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import { useAuthStore } from '@/store/auth'
import { day, money } from '@/lib/billing'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Stat, usePlatform } from './shared'
import WorkspaceDetail from './WorkspaceDetail'
import PaymentsQueue from './PaymentsQueue'
import Pricing from './Pricing'
import PlatformSettings from './PlatformSettings'

export interface PlatformWorkspace {
  id: number; name: string; slug: string; plan: 'free' | 'pro'; stored_plan: string; plan_expires_at: string | null
  in_grace: boolean; status: 'active' | 'archived' | 'suspended' | 'closed'; status_reason: string | null; archived_at: string | null
  /** Closed by its owner: deleted for good at delete_after unless reopened or reactivated. */
  closed_at?: string | null; delete_after?: string | null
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

function Workspaces() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const q = new URLSearchParams({ ...(search.trim() ? { search: search.trim() } : {}), ...(status ? { status } : {}) }).toString()
  const overview = usePlatform<Overview>('/overview')
  const list = usePlatform<PlatformWorkspace[]>(`/workspaces${q ? `?${q}` : ''}`)
  const o = overview.data
  return (
    <div className="space-y-5">
      {o && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-9">
          <Stat label="Workspaces" value={o.workspaces} />
          <Stat label="Pro" value={o.pro} />
          <Stat label="Free" value={o.free} />
          <Stat label="Renewing in 30 days" value={o.renewing_30d} />
          <Stat label="In grace" value={o.in_grace} tone={o.in_grace ? 'warn' : undefined} />
          <Stat label="Archived" value={o.archived} />
          <Stat label="Closed" value={o.closed} />
          <Stat label="Slips to review" value={o.pending_payments} tone={o.pending_payments ? 'warn' : undefined} />
          <Stat label={`Paid in ${new Date().getFullYear()}`} value={money(o.revenue_this_year, o.currency)} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search name, slug or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All workspaces">
          <option value="">All workspaces</option><option value="pro">Pro</option><option value="free">Free</option>
          <option value="grace">In grace</option><option value="archived">Archived</option><option value="suspended">Suspended</option><option value="closed">Closed</option>
        </Select>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500">
            <tr><th className="px-3 py-2 font-medium">Workspace</th><th className="px-3 py-2 font-medium">Owner</th><th className="px-3 py-2 font-medium">Plan</th>
              <th className="px-3 py-2 font-medium">Pro until</th><th className="px-3 py-2 text-right font-medium">Users</th><th className="px-3 py-2 text-right font-medium">Assets</th>
              <th className="px-3 py-2 text-right font-medium">Records</th><th className="px-3 py-2 font-medium">Joined</th></tr>
          </thead>
          <tbody className="divide-y">
            {list.data?.map((w) => (
              <tr key={w.id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(`/platform/workspaces/${w.id}`)}>
                <td className="px-3 py-2"><span className="font-medium">{w.name}</span><span className="block text-xs text-gray-400">{w.slug}</span></td>
                <td className="px-3 py-2 text-gray-600">{w.owner_email}</td>
                <td className="px-3 py-2"><WorkspaceBadge w={w} /></td>
                <td className="px-3 py-2 text-gray-600">{day(w.plan_expires_at)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{w.users}</td>
                <td className="px-3 py-2 text-right tabular-nums">{w.assets}</td>
                <td className="px-3 py-2 text-right tabular-nums">{w.records}</td>
                <td className="px-3 py-2 text-gray-500">{day(w.created_at)}</td>
              </tr>
            ))}
            {list.data?.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-500">No workspaces match.</td></tr>}
          </tbody>
        </table>
      </div>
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
  // Your own account settings stay open, so an authenticator can be set up first.
  if (section === 'profile' || section === 'security') return <PlatformSettings section={section} />
  if (!user?.is_platform_admin) {
    return <div className="py-16 text-center text-sm text-gray-500">This page is for Keepit staff. <Link className="text-primary" to="/dashboard">Back to the dashboard</Link></div>
  }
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
