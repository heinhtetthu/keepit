import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, Boxes, Check, ChevronDown, Clock, Download, FileArchive, FileSpreadsheet, FileText, FolderTree, KeyRound, Loader2,
  Lock, RotateCcw, ShieldOff, Trash2, Users, XCircle,
} from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { saveFile } from '@/lib/billing'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'
import { Notice, Panel } from '@/components/settings/kit'
import { usePlan } from '@/lib/plan'
import { cn } from '@/lib/utils'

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
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000))

export function useExports() {
  return useQuery<DataExport[]>({
    queryKey: ['data-exports'],
    queryFn: async () => (await api.get('/workspace/exports')).data,
    // Poll while one is being built, so it turns into a Download button by itself.
    refetchInterval: (q) => (q.state.data ?? []).some((e) => e.status === 'pending' || e.status === 'processing') ? 5000 : false,
  })
}

/* ---------------------------------------------------------------- what the workspace holds */

const HOLDINGS = [
  { key: 'assets', label: 'Assets', icon: Boxes, to: '/assets' },
  { key: 'records', label: 'Records', icon: FileText, to: '/records' },
  { key: 'record_types', label: 'Record types', icon: FolderTree, to: '/record-types' },
  { key: 'documents', label: 'Documents', icon: FileArchive, to: '/documents' },
  { key: 'users', label: 'Users', icon: Users, to: '/users' },
] as const

function Holdings({ usage, name }: { usage: Record<string, number>; name: string }) {
  return (
    <section className="rounded-xl border bg-white p-4 shadow-soft">
      <p className="text-xs font-medium uppercase tracking-wider text-gray-400">What {name} holds</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {HOLDINGS.map(({ key, label, icon: Icon, to }) => (
          <Link key={key} to={to} className="card-hover press group rounded-lg border bg-gray-50/60 px-3 py-2.5">
            <span className="flex items-center gap-1.5 text-xs text-gray-500"><Icon className="h-3.5 w-3.5 text-primary" />{label}</span>
            <span className="mt-1 block text-xl font-semibold tabular-nums text-gray-900">{(usage[key] ?? 0).toLocaleString()}</span>
          </Link>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-gray-400">Everything here, with its history and uploaded files, goes into an export.</p>
    </section>
  )
}

/* ---------------------------------------------------------------- export */

const STEPS = ['Requested', 'Building the ZIP', 'Ready to download'] as const

function Progress({ e }: { e: DataExport }) {
  const at = e.status === 'pending' ? 0 : e.status === 'processing' ? 1 : 2
  const failed = e.status === 'failed'
  return (
    <ol className="flex items-center gap-2" aria-label="Export progress">
      {STEPS.map((label, i) => {
        const done = !failed && i < at || (e.status === 'ready' && i === 2)
        const current = !failed && i === at && e.status !== 'ready'
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold',
              done ? 'border-green-500 bg-green-500 text-white' : current ? 'border-primary bg-primary-soft text-primary' : failed && i === at ? 'border-red-300 bg-red-50 text-red-600' : 'bg-white text-gray-400')}>
              {done ? <Check className="h-3.5 w-3.5" /> : current ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : failed && i === at ? <XCircle className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={cn('truncate text-xs', done || current ? 'font-medium text-gray-900' : 'text-gray-400')}>{label}</span>
            {i < STEPS.length - 1 && <span className={cn('h-px flex-1', done ? 'bg-green-400' : 'bg-gray-200')} />}
          </li>
        )
      })}
    </ol>
  )
}

const INCLUDED = [
  { icon: FileSpreadsheet, title: 'Spreadsheets (CSV)', text: 'Assets, employees, every record type, renewals, seat history, documents and your lists. Opens in Excel or Google Sheets.' },
  { icon: FileText, title: 'Exact data (JSON)', text: 'The same lists with exact values, for moving to another system.' },
  { icon: FileArchive, title: 'Uploaded files', text: 'Every document file, named by its id and file name.' },
  { icon: Boxes, title: 'Asset history', text: 'Assignments, repairs, maintenance checks and borrows for each asset.' },
]
const LEFT_OUT = [
  { icon: Lock, title: 'Passwords and passkeys', text: 'Nobody can sign in with an export.' },
  { icon: KeyRound, title: 'API tokens and bot tokens', text: 'Create new ones in the system you move to.' },
  { icon: ShieldOff, title: 'Secret field values', text: 'Reveal them in Keepit when you need them.' },
]

function Inside() {
  const [tab, setTab] = useState<'in' | 'out'>('in')
  const items = tab === 'in' ? INCLUDED : LEFT_OUT
  return (
    <div className="rounded-lg border bg-gray-50/60 p-3">
      <div role="tablist" className="inline-flex rounded-lg bg-white p-0.5 text-xs shadow-soft">
        {([['in', `What's inside`], ['out', 'Left out on purpose']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={cn('press rounded-md px-3 py-1.5 font-medium transition-colors', tab === id ? 'bg-primary text-white' : 'text-gray-600 hover:text-gray-900')}>
            {label}
          </button>
        ))}
      </div>
      <ul key={tab} className="mt-3 grid animate-page-in gap-2 sm:grid-cols-2">
        {items.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-2.5 rounded-lg bg-white p-2.5">
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', tab === 'in' ? 'text-green-600' : 'text-gray-400')} />
            <span><span className="block text-sm font-medium text-gray-900">{title}</span><span className="text-xs leading-relaxed text-gray-500">{text}</span></span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Export everything: queue a ZIP, follow it being built, download a ready one. Owner only. */
export function ExportPanel({ slug }: { slug: string }) {
  const qc = useQueryClient()
  const { data: exports = [], isLoading } = useExports()
  const [busy, setBusy] = useState<string | null>(null)
  const [showOlder, setShowOlder] = useState(false)
  const start = useMutation({
    mutationFn: () => api.post('/workspace/exports'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['data-exports'] }); toast.success("Export started. We'll email you when it's ready.") },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const latest = exports[0]
  const older = exports.slice(1)
  const working = exports.some((e) => e.status === 'pending' || e.status === 'processing')
  const download = async (e: DataExport) => {
    setBusy(e.id)
    try { await saveFile(`/workspace/exports/${e.id}/download`, `keepit-${slug}-${e.created_at.slice(0, 10)}.zip`) }
    catch (err) { toast.error(errorMessage(err)) }
    finally { setBusy(null) }
  }
  const exportButton = (
    <Button size="sm" variant={latest?.status === 'ready' ? 'outline' : 'default'} onClick={() => start.mutate()} loading={start.isPending} disabled={working}>
      <FileArchive className="mr-1.5 h-4 w-4" />{working ? 'Preparing…' : latest ? 'New export' : 'Export all data'}
    </Button>
  )
  return (
    <Panel icon={FileArchive} title="Export all data" actions={exportButton}
      description="One ZIP with every asset, employee, record and document. Built in the background; we email you when it is ready.">
      <div className="space-y-3">
        {isLoading ? <div className="h-24 animate-pulse rounded-lg bg-gray-100" /> : !latest ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed px-4 py-6 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary"><Download className="h-5 w-5" /></span>
            <p className="mt-2 text-sm font-medium text-gray-900">No export yet</p>
            <p className="mt-0.5 max-w-sm text-xs text-gray-500">Take a copy any time: for your own backup, an audit, or before moving to another system.</p>
          </div>
        ) : (
          <div className={cn('animate-pop-in rounded-lg border p-3', latest.status === 'ready' ? 'border-green-200 bg-green-50/40' : latest.status === 'failed' ? 'border-red-200 bg-red-50/40' : 'bg-white')}>
            <Progress e={latest} />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 max-sm:basis-[70%]">
                <p className="text-sm font-medium text-gray-900">Asked for {when(latest.created_at)}{latest.requested_by_name ? ` by ${latest.requested_by_name}` : ''}</p>
                <p className="text-xs text-gray-500">
                  {latest.status === 'ready' ? `${size(latest.size_bytes)} · downloadable for ${daysLeft(latest.expires_at)} more day${daysLeft(latest.expires_at) === 1 ? '' : 's'}`
                    : latest.status === 'failed' ? latest.error : 'You can leave this page; it keeps going and we email you.'}
                </p>
              </div>
              {latest.status === 'ready' && (
                <Button size="sm" onClick={() => download(latest)} loading={busy === latest.id}><Download className="mr-1.5 h-4 w-4" />Download ZIP</Button>
              )}
              {latest.status === 'failed' && <Button size="sm" variant="outline" onClick={() => start.mutate()} loading={start.isPending}><RotateCcw className="mr-1.5 h-4 w-4" />Try again</Button>}
            </div>
            {latest.status === 'ready' && (
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-green-100" title="Time left to download">
                <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${Math.min(100, (daysLeft(latest.expires_at) / 7) * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        <Inside />
        {older.length > 0 && (
          <div>
            <button onClick={() => setShowOlder((v) => !v)} className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900" aria-expanded={showOlder}>
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showOlder && 'rotate-180')} />Earlier exports ({older.length})
            </button>
            {showOlder && (
              <ul className="mt-2 animate-page-in divide-y rounded-lg border">
                {older.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 max-sm:basis-[70%]">
                      <span className="block text-gray-900">{when(e.created_at)}</span>
                      <span className="text-xs text-gray-500">{e.status === 'ready' ? `${size(e.size_bytes)} · until ${when(e.expires_at)}` : e.status === 'failed' ? 'Failed' : 'Preparing…'}</span>
                    </span>
                    {e.status === 'ready' && <Button size="sm" variant="ghost" onClick={() => download(e)} loading={busy === e.id}><Download className="h-4 w-4" /><span className="sr-only">Download</span></Button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  )
}

/* ---------------------------------------------------------------- close */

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

function Timeline({ days }: { days: number }) {
  const steps = [
    { icon: Lock, title: 'Closed today', text: 'Nobody can use it; reminders and emails stop.' },
    { icon: Clock, title: `Next ${days} days`, text: 'Sign in to reopen it or download an export.' },
    { icon: Trash2, title: `Day ${days}`, text: 'Everything is deleted for good.' },
  ]
  return (
    <ol className="grid gap-2 sm:grid-cols-3">
      {steps.map(({ icon: Icon, title, text }, i) => (
        <li key={title} className="relative rounded-lg border border-red-100 bg-red-50/40 p-2.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-red-700"><Icon className="h-3.5 w-3.5" />{i + 1}. {title}</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-gray-600">{text}</span>
        </li>
      ))}
    </ol>
  )
}

/** Settings > Your data (owner only): what the workspace holds, export everything, or close it. */
export default function YourDataSettings() {
  const { data: plan } = usePlan()
  const { data: closure } = useQuery<Closure>({ queryKey: ['workspace-closure'], queryFn: async () => (await api.get('/workspace/closure')).data })
  const [confirming, setConfirming] = useState(false)
  if (!plan) return null
  const days = closure?.retention_days ?? 30
  return (
    <div className="space-y-4">
      <Holdings usage={plan.usage} name={plan.workspace.name} />
      <ExportPanel slug={plan.workspace.slug} />
      <Panel icon={Trash2} title="Danger zone: close workspace" className="border-red-200"
        description={`Closes ${plan.workspace.name} for everyone at once. This is what happens next:`}
        actions={plan.is_demo ? undefined : <Button size="sm" variant="destructive" onClick={() => setConfirming(true)}>Close workspace</Button>}>
        <div className="space-y-3">
          <Timeline days={days} />
          <p className="flex items-start gap-2 text-xs leading-relaxed text-gray-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
            {plan.is_demo ? 'The demo workspace cannot be closed.' : 'Export your data first if you may need it later. Keepit Pro time already paid for is not refunded.'}
          </p>
        </div>
      </Panel>
      {confirming && <CloseDialog name={plan.workspace.name} days={days} onClose={() => setConfirming(false)} />}
    </div>
  )
}
