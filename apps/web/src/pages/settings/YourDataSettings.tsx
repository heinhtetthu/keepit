import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Download, FileArchive, Trash2 } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { saveFile } from '@/lib/billing'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'
import { Notice, Panel, StatusPill } from '@/components/settings/kit'
import { usePlan } from '@/lib/plan'

export interface DataExport {
  id: string; status: 'pending' | 'processing' | 'ready' | 'failed'; error: string | null; requested_by_name: string
  created_at: string; finished_at: string | null; expires_at: string; size_bytes: number | null
}
export interface Closure {
  status: string; closed_at: string | null; closed_by_name: string | null; delete_after: string | null
  retention_days: number; export_days: number
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
function size(n: number | null) {
  if (!n) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0, v = n
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v.toFixed(i ? 1 : 0)} ${units[i]}`
}

export function useExports() {
  return useQuery<DataExport[]>({
    queryKey: ['data-exports'],
    queryFn: async () => (await api.get('/workspace/exports')).data,
    // Poll while one is being built, so it turns into a Download button by itself.
    refetchInterval: (q) => (q.state.data ?? []).some((e) => e.status === 'pending' || e.status === 'processing') ? 5000 : false,
  })
}

/** Export everything: queue a ZIP, see recent exports, download a ready one. Owner only. */
export function ExportPanel({ slug }: { slug: string }) {
  const qc = useQueryClient()
  const { data: exports = [] } = useExports()
  const [busy, setBusy] = useState<string | null>(null)
  const start = useMutation({
    mutationFn: () => api.post('/workspace/exports'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['data-exports'] }); toast.success("Export started. We'll email you when it's ready.") },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const working = exports.some((e) => e.status === 'pending' || e.status === 'processing')
  const download = async (e: DataExport) => {
    setBusy(e.id)
    try { await saveFile(`/workspace/exports/${e.id}/download`, `keepit-${slug}-${e.created_at.slice(0, 10)}.zip`) }
    catch (err) { toast.error(errorMessage(err)) }
    finally { setBusy(null) }
  }
  return (
    <Panel icon={FileArchive} title="Export all data"
      description="One ZIP with every asset, employee, record and document: spreadsheets (CSV), exact data (JSON) and the uploaded files themselves."
      actions={<Button size="sm" onClick={() => start.mutate()} loading={start.isPending} disabled={working}>{working ? 'Preparing…' : 'Export all data'}</Button>}>
      <p className="text-xs leading-relaxed text-gray-500">
        It is built in the background; we email you a link when it is ready, and it can be downloaded here for 7 days.
        Passwords, security keys, API tokens and the values of Secret fields are left out.
      </p>
      {exports.length > 0 && (
        <ul className="mt-3 divide-y rounded-lg border">
          {exports.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-gray-900">{when(e.created_at)}</p>
                <p className="text-xs text-gray-500">
                  {e.status === 'ready' ? `${size(e.size_bytes)} · available until ${when(e.expires_at)}` : e.status === 'failed' ? e.error : 'Being prepared…'}
                </p>
              </div>
              {e.status === 'ready'
                ? <Button size="sm" variant="outline" onClick={() => download(e)} loading={busy === e.id}><Download className="mr-1.5 h-4 w-4" />Download</Button>
                : <StatusPill tone={e.status === 'failed' ? 'warn' : 'off'}>{e.status === 'failed' ? 'Failed' : 'Preparing'}</StatusPill>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function CloseDialog({ name, days, onClose }: { name: string; days: number; onClose: () => void }) {
  const qc = useQueryClient()
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const close = useMutation({
    mutationFn: () => api.post('/workspace/close', { password }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['workspace-plan'] }); qc.invalidateQueries({ queryKey: ['my-workspaces'] }); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  const ready = typed.trim() === name.trim() && password.length > 0
  return (
    <Modal title={`Close ${name}?`} onClose={onClose} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Keep it</Button>
        <Button variant="destructive" disabled={!ready} loading={close.isPending} onClick={() => close.mutate()}>Close workspace</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready) close.mutate() }}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-600">
          <li>Nobody can use it from now on, and reminders stop.</li>
          <li>Everything in it is deleted for good after {days} days.</li>
          <li>Until then you can sign in, reopen it, or download an export.</li>
        </ul>
        {error && <Notice>{error}</Notice>}
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-gray-900">Type the workspace name: <b>{name}</b></span>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-gray-900">Your password</span>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

/** Settings > Your data (owner only): export everything, or close the workspace. */
export default function YourDataSettings() {
  const { data: plan } = usePlan()
  const { data: closure } = useQuery<Closure>({ queryKey: ['workspace-closure'], queryFn: async () => (await api.get('/workspace/closure')).data })
  const [confirming, setConfirming] = useState(false)
  if (!plan) return null
  const days = closure?.retention_days ?? 30
  return (
    <div className="space-y-4">
      <ExportPanel slug={plan.workspace.slug} />
      <Panel icon={Trash2} title="Close workspace" className="border-red-200"
        description={`Closes ${plan.workspace.name} for everyone at once. Its data is deleted for good ${days} days later; until then you can reopen it.`}
        actions={plan.is_demo ? undefined : <Button size="sm" variant="destructive" onClick={() => setConfirming(true)}>Close workspace</Button>}>
        <p className="flex items-start gap-2 text-xs leading-relaxed text-gray-500">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          {plan.is_demo ? 'The demo workspace cannot be closed.' : 'Export your data first if you may need it later. Keepit Pro time already paid for is not refunded.'}
        </p>
      </Panel>
      {confirming && <CloseDialog name={plan.workspace.name} days={days} onClose={() => setConfirming(false)} />}
    </div>
  )
}
