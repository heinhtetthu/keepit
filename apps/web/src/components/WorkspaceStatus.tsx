import Rich from '@/i18n/Rich'
import { tx, said } from '@/i18n'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Archive, Ban, Clock, LifeBuoy, LogOut, RotateCcw, Trash2 } from 'lucide-react'
import { errorMessage, writeTime } from '@workspace/core'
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

const LIMITS = { users: 'billing:limits.users', assets: 'billing:limits.assets', records: 'billing:limits.records', record_types: 'billing:limits.recordTypes', documents: 'billing:limits.documents' } as const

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
          <span className="min-w-0 flex-1 max-sm:basis-[70%]"><Rich k="billing:keepitSupportInWorkspaceNameUntil" v={{ workspace_name: support.workspace_name, writeTime: writeTime(new Date(support.expires_at), { hour: '2-digit', minute: '2-digit' }), reason: support.reason }} c={{ b: <b /> }} /></span>
          <button onClick={leave} disabled={leaving} className="press rounded-md bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25">{leaving ? tx('billing:leaving') : tx('billing:backToConsole')}</button>
        </div>
      )}
      {plan?.in_grace && plan.status === 'active' && (
        <a href="/settings/plan" className="flex items-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900 hover:bg-amber-200">
          <Clock className="h-4 w-4 shrink-0" />
          <span><Rich k="billing:keepitProHasEndedEverythingKeeps" v={{ day: day(plan.grace_ends_at) }} c={{ b: <b /> }} /></span>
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
      <p className="mb-2 text-sm font-medium">{tx('billing:yourOtherWorkspaces')}</p>
      <WorkspaceList items={others} />
    </div>
  )
}

function SignOut() {
  const logout = useAuthStore((s) => s.logout)
  return (
    <Button variant="ghost" size="sm" onClick={async () => { try { await api.post('/auth/logout') } catch { /* signed out anyway */ } logout(); window.location.assign('/login') }}>
      <LogOut className="mr-1.5 h-4 w-4" />{tx('billing:signOut')}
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
      toast.success(tx('billing:welcomeBackEverythingIsExactlyAs'))
    } catch (e) { toast.error(errorMessage(e)) } finally { setReopening(false) }
  }
  return (
    <div className="space-y-5 animate-page-in">
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-red-100 p-3 text-red-600"><Trash2 className="h-7 w-7" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{data.workspace.name}</p>
          <h1 className="text-xl font-semibold">{tx('billing:thisWorkspaceIsClosed')}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {data.status_reason ? `${said(data.status_reason)}. ` : ''}
            {data.delete_after ? <><Rich k="billing:allItsDataWillBeDeleted" v={{ fmtDay: fmtDay(data.delete_after) }} c={{ b: <b /> }} />{' '}</> : null}
            {owner ? tx('billing:untilThenYouCanReopenIt') : tx('billing:untilThenOnlyTheWorkspaceOwner')}
          </p>
          {owner && <Button className="mt-3" onClick={reopen} loading={reopening}><RotateCcw className="mr-1.5 h-4 w-4" />{tx('billing:reopenWorkspace')}</Button>}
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
  const overList = over.length ? ` (${over.map((k) => tx(LIMITS[k], { count: data.usage[k] })).join(', ')})` : ''
  return (
    <div className="space-y-5 animate-page-in">
      <div className="flex items-start gap-4">
        <div className={lock === 'archived' ? 'rounded-2xl bg-primary-soft p-3 text-primary' : 'rounded-2xl bg-red-100 p-3 text-red-600'}>
          {lock === 'archived' ? <Archive className="h-7 w-7" /> : <Ban className="h-7 w-7" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{data.workspace.name}</p>
          <h1 className="text-xl font-semibold">{lock === 'archived' ? tx('billing:renewToRestoreYourData') : tx('billing:thisWorkspaceIsSuspended')}</h1>
          {lock === 'archived' ? (
            <p className="mt-1 text-sm text-gray-600">
              {data.expires_at ? tx('billing:proEndedOn', { day: day(data.expires_at), over: overList }) : tx('billing:proEnded', { over: overList })}
            </p>
          ) : (
            <p className="mt-1 text-sm text-gray-600">{data.status_reason ? tx('billing:reasonStatusReasonYourDataIs', { status_reason: said(data.status_reason) }) : tx('billing:yourDataIsKeptContactKeepit')}</p>
          )}
        </div>
        <SignOut />
      </div>
      {lock === 'archived' && <div className="rounded-xl border p-4"><BillingSection headline="Renew Keepit Pro" /></div>}
      <OtherWorkspaces />
    </div>
  )
}
