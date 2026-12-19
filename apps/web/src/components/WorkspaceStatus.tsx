import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Archive, Ban, Clock, LifeBuoy, LogOut, RotateCcw, Trash2 } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { day } from '@/lib/billing'
import { usePlan, type PlanLimit } from '@/lib/plan'
import { enterSession, useWorkspaces } from '@/lib/workspaces'
import { useAuthStore } from '@/store/auth'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toaster'
import BillingSection from '@/components/billing/BillingSection'
import { WorkspaceList } from './WorkspaceSwitcher'
import { ExportPanel, fmtDay } from '@/pages/settings/YourDataSettings'

const LIMIT_NAMES: Record<PlanLimit, string> = { users: 'users', assets: 'assets', records: 'records', record_types: 'record types', documents: 'documents' }

/** Banners above the app: Keepit support working here, and Pro in its grace period. */
export function WorkspaceBanners() {
  const user = useAuthStore((s) => s.user)
  const { data: plan } = usePlan()
  const [leaving, setLeaving] = useState(false)
  const support = user?.support
  const leave = async () => {
    setLeaving(true)
    try { await enterSession((await api.post('/platform/support/exit')).data.access_token, '/platform') }
    catch (e) { toast.error(errorMessage(e)); setLeaving(false) }
  }
  return (
    <>
      {support && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-violet-600 px-4 py-2 text-sm text-white">
          <LifeBuoy className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1"><b>Keepit support</b> in {support.workspace_name} until {new Date(support.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Reason: {support.reason}</span>
          <button onClick={leave} disabled={leaving} className="press rounded-md bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25">{leaving ? 'Leaving…' : 'Back to console'}</button>
        </div>
      )}
      {plan?.in_grace && plan.status === 'active' && (
        <a href="/settings/plan" className="flex items-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900 hover:bg-amber-200">
          <Clock className="h-4 w-4 shrink-0" />
          <span>Keepit Pro has ended. Everything keeps working until <b>{day(plan.grace_ends_at)}</b>; renew before then to keep it.</span>
        </a>
      )}
    </>
  )
}

export type WorkspaceLock = 'archived' | 'suspended' | 'closed'

/** True when the whole workspace is locked: archived (Pro ended, over Free), suspended by Keepit,
    or closed by its owner. Keepit support still works inside it. */
export function useWorkspaceLock(): WorkspaceLock | null {
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const { data } = usePlan()
  useEffect(() => {
    const onLocked = () => qc.invalidateQueries({ queryKey: ['workspace-plan'] })
    window.addEventListener('keepit:workspace-locked', onLocked)
    return () => window.removeEventListener('keepit:workspace-locked', onLocked)
  }, [qc])
  if (!data || user?.support || user?.is_platform_admin) return null
  return data.status === 'archived' || data.status === 'suspended' || data.status === 'closed' ? data.status : null
}

function OtherWorkspaces() {
  const { data = [] } = useWorkspaces()
  const others = data.filter((w) => !w.current)
  if (!others.length) return null
  return (
    <div className="rounded-xl border p-4">
      <p className="mb-2 text-sm font-medium">Your other workspaces</p>
      <WorkspaceList items={others} />
    </div>
  )
}

function SignOut() {
  const logout = useAuthStore((s) => s.logout)
  return (
    <Button variant="ghost" size="sm" onClick={async () => { try { await api.post('/auth/logout') } catch { /* signed out anyway */ } logout(); window.location.assign('/login') }}>
      <LogOut className="mr-1.5 h-4 w-4" />Sign out
    </Button>
  )
}

/** Closed by its owner: the owner can reopen it or export everything until it is deleted. */
function ClosedWorkspace() {
  const qc = useQueryClient()
  const { data } = usePlan()
  const owner = useAuthStore((s) => !!s.user?.is_owner)
  const [reopening, setReopening] = useState(false)
  if (!data) return null
  const reopen = async () => {
    setReopening(true)
    try {
      await api.post('/workspace/reopen')
      await qc.invalidateQueries({ queryKey: ['workspace-plan'] })
      qc.invalidateQueries({ queryKey: ['my-workspaces'] })
      toast.success('Welcome back. Everything is exactly as it was.')
    } catch (e) { toast.error(errorMessage(e)) } finally { setReopening(false) }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5 py-6 animate-page-in">
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-red-100 p-3 text-red-600"><Trash2 className="h-7 w-7" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{data.workspace.name}</p>
          <h1 className="text-xl font-semibold">This workspace is closed</h1>
          <p className="mt-1 text-sm text-gray-600">
            {data.status_reason ? `${data.status_reason}. ` : ''}
            {data.delete_after ? <>All its data will be deleted for good on <b>{fmtDay(data.delete_after)}</b>. </> : null}
            {owner ? 'Until then you can reopen it, or download an export of everything.' : 'Until then only the workspace owner can reopen it.'}
          </p>
          {owner && <Button className="mt-3" onClick={reopen} loading={reopening}><RotateCcw className="mr-1.5 h-4 w-4" />Reopen workspace</Button>}
        </div>
        <SignOut />
      </div>
      {owner && <ExportPanel slug={data.workspace.slug} />}
      <OtherWorkspaces />
    </div>
  )
}

/** The only screen an archived, suspended or closed workspace shows. */
export function LockedWorkspace({ lock }: { lock: WorkspaceLock }) {
  const { data } = usePlan()
  if (lock === 'closed') return <ClosedWorkspace />
  if (!data) return null
  const over = data.limits ? (Object.keys(data.limits) as PlanLimit[]).filter((k) => data.usage[k] > (data.limits![k] ?? Infinity)) : []
  return (
    <div className="mx-auto max-w-3xl space-y-5 py-6 animate-page-in">
      <div className="flex items-start gap-4">
        <div className={lock === 'archived' ? 'rounded-2xl bg-primary-soft p-3 text-primary' : 'rounded-2xl bg-red-100 p-3 text-red-600'}>
          {lock === 'archived' ? <Archive className="h-7 w-7" /> : <Ban className="h-7 w-7" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{data.workspace.name}</p>
          <h1 className="text-xl font-semibold">{lock === 'archived' ? 'Renew to restore your data' : 'This workspace is suspended'}</h1>
          {lock === 'archived' ? (
            <p className="mt-1 text-sm text-gray-600">
              Keepit Pro ended{data.expires_at ? ` on ${day(data.expires_at)}` : ''} and this workspace holds more than the Free plan allows
              {over.length ? ` (${over.map((k) => `${data.usage[k]} ${LIMIT_NAMES[k]}`).join(', ')})` : ''}.
              All your data is kept safely. Renew and everything comes back at once, exactly as it was.
            </p>
          ) : (
            <p className="mt-1 text-sm text-gray-600">{data.status_reason ? `Reason: ${data.status_reason}. ` : ''}Your data is kept. Contact Keepit support to reactivate it.</p>
          )}
        </div>
        <SignOut />
      </div>
      {lock === 'archived' && <div className="rounded-xl border p-4"><BillingSection headline="Renew Keepit Pro" /></div>}
      <OtherWorkspaces />
    </div>
  )
}
