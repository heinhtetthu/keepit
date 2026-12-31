import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { Building2, Check, Plus } from 'lucide-react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from '@/components/ui/toaster'
import { errorMessage } from '@workspace/core'
import { createWorkspace, switchWorkspace, useWorkspaces, type Membership } from '@/lib/workspaces'

/** A list of the person's workspaces; picking another one switches to it. */
export function WorkspaceList({ items, onPicked }: { items: Membership[]; onPicked?: (w: Membership) => void }) {
  const [busy, setBusy] = useState<number | null>(null)
  return (
    <div className="space-y-1">
      {items.map((w) => (
        <button key={w.workspace_id} disabled={busy !== null}
          onClick={async () => {
            onPicked?.(w)
            if (w.current) return
            setBusy(w.workspace_id)
            try { await switchWorkspace(w.workspace_id) } catch (e) { toast.error(errorMessage(e)); setBusy(null) }
          }}
          className="press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-gray-100 disabled:opacity-60">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-xs font-semibold text-primary">{w.name.charAt(0).toUpperCase()}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-gray-900">{w.name}</span>
            <span className="block text-xs text-gray-500">{w.is_admin ? tx('nav:admin') : tx('nav:member')} · {w.status === 'archived' ? tx('nav:archived') : w.status === 'suspended' ? tx('nav:suspended') : w.status === 'closed' ? tx('nav:closed') : w.plan === 'pro' ? 'Pro' : 'Free'}</span>
          </span>
          {w.current ? <Check className="h-4 w-4 text-primary" /> : busy === w.workspace_id ? <span className="text-xs text-gray-400">{tx('common:opening')}</span> : null}
        </button>
      ))}
    </div>
  )
}

/** Account menu section: switch workspace, or create another one. */
export default function WorkspaceSwitcher({ close }: { close: () => void }) {
  const { data = [] } = useWorkspaces()
  return (
    <div className="mb-1 border-b pb-1">
      <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400"><Building2 className="h-3.5 w-3.5" />{tx('nav:workspaces')}</p>
      {data.length > 0 && <WorkspaceList items={data} />}
      <button className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
        onClick={() => { close(); window.dispatchEvent(new Event('keepit:create-workspace')) }}>
        <Plus className="h-4 w-4 text-gray-400" />{' '}{tx('nav:createAWorkspace')}
      </button>
    </div>
  )
}

/** "Create a workspace" dialog (mounted once in the layout; opened from the account menu). */
export function CreateWorkspaceDialog() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const show = () => { setOpen(true); setName(''); setError(''); setBusy(false) }
    window.addEventListener('keepit:create-workspace', show)
    return () => window.removeEventListener('keepit:create-workspace', show)
  }, [])
  if (!open) return null
  return (
    <Modal title={tx('nav:createAWorkspace')} subtitle={tx('nav:aNewCompanyOnTheFree')} size="sm"
      onClose={() => setOpen(false)}
      footer={<>
        <Button variant="outline" onClick={() => setOpen(false)}>{tx('common:cancel')}</Button>
        <Button form="new-workspace" disabled={busy || name.trim().length < 2}>{busy ? tx('nav:creating') : tx('nav:create')}</Button>
      </>}>
      <form id="new-workspace" className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try { await createWorkspace(name.trim()) }
        catch (err: any) { setError(err?.response?.data?.error?.message || tx('nav:couldNotCreateTheWorkspace')); setBusy(false) }
      }}>
        {error && <p className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">{tx('nav:companyName')}</span><Input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} autoFocus required /></label>
        <p className="text-xs text-gray-500">{tx('nav:youSignInWithTheSame')}</p>
        <Badge variant="secondary">{tx('nav:freePlan')}</Badge>
      </form>
    </Modal>
  )
}
