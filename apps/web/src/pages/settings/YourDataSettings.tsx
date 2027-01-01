import Rich from '@/i18n/Rich'
import { tx, said, locale } from '@/i18n'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, Boxes, Check, ChevronDown, Clock, Database, Download, FileArchive, FileSpreadsheet, FileText, FolderTree, KeyRound, Loader2,
  Lock, RotateCcw, ShieldOff, Trash2, Users, XCircle,
} from 'lucide-react'
import { errorMessage, writeDate, writeDateTime } from '@workspace/core'
import api from '@/lib/api'
import { saveBlob, saveFile } from '@/lib/billing'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'
import ConfirmItsYou, { type Proof } from '@/components/settings/ConfirmItsYou'
import { Notice, Panel } from '@/components/settings/kit'
import TelegramCopies from './TelegramCopies'
import { usePlan } from '@/lib/plan'
import { cn } from '@/lib/utils'

export interface DataExport {
  id: string; kind: 'zip' | 'sql'; status: 'pending' | 'processing' | 'ready' | 'failed'; error: string | null; requested_by_name: string
  created_at: string; finished_at: string | null; expires_at: string; size_bytes: number | null
}
export interface Closure {
  status: string; closed_at: string | null; closed_by_name: string | null; delete_after: string | null
  retention_days: number; export_days: number
}

const when = (iso: string) => writeDateTime(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const fmtDay = (iso: string) => writeDate(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric' })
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
  { key: 'assets', label: tx('common:assets'), icon: Boxes, to: '/assets' },
  { key: 'records', label: tx('common:records'), icon: FileText, to: '/records' },
  { key: 'record_types', label: tx('common:recordTypes2'), icon: FolderTree, to: '/record-types' },
  { key: 'documents', label: tx('common:documents'), icon: FileArchive, to: '/documents' },
  { key: 'users', label: tx('common:users'), icon: Users, to: '/users' },
] as const

function Holdings({ usage, name }: { usage: Record<string, number>; name: string }) {
  return (
    <section className="rounded-xl border bg-white p-4 shadow-soft">
      <p className="text-xs font-medium uppercase tracking-wider text-gray-400">{tx('settings:whatNameHolds', { name })}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {HOLDINGS.map(({ key, label, icon: Icon, to }) => (
          <Link key={key} to={to} className="card-hover press group rounded-lg border bg-gray-50/60 px-3 py-2.5">
            <span className="flex items-center gap-1.5 text-xs text-gray-500"><Icon className="h-3.5 w-3.5 text-primary" />{label}</span>
            <span className="mt-1 block text-xl font-semibold tabular-nums text-gray-900">{(usage[key] ?? 0).toLocaleString(locale())}</span>
          </Link>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-gray-400">{tx('settings:everythingHereWithItsHistoryAnd')}</p>
    </section>
  )
}

/* ---------------------------------------------------------------- export */

const STEPS = [tx('settings:requested'), tx('settings:buildingTheFile'), tx('settings:readyToDownload')] as const

function Progress({ e }: { e: DataExport }) {
  const at = e.status === 'pending' ? 0 : e.status === 'processing' ? 1 : 2
  const failed = e.status === 'failed'
  return (
    <ol className="flex items-center gap-2" aria-label={tx('settings:exportProgress')}>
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
  { icon: FileSpreadsheet, title: tx('settings:spreadsheetsCSV'), text: tx('settings:assetsEmployeesEveryRecordTypeRenewals') },
  { icon: FileText, title: tx('settings:exactDataJSON'), text: tx('settings:theSameListsWithExactValues') },
  { icon: FileArchive, title: tx('settings:uploadedFiles'), text: tx('settings:everyDocumentFileNamedByIts') },
  { icon: Boxes, title: tx('settings:assetHistory'), text: tx('settings:assignmentsRepairsMaintenanceChecksAndBorrows') },
  { icon: Database, title: tx('settings:sqlFileDatabase'), text: tx('settings:sqlFileHolds') },
]
const LEFT_OUT = [
  { icon: Lock, title: tx('settings:passwordsAndPasskeys'), text: tx('settings:nobodyCanSignInWithAn') },
  { icon: KeyRound, title: tx('settings:apiTokensAndBotTokens'), text: tx('settings:createNewOnesInTheSystem') },
  { icon: ShieldOff, title: tx('settings:secretFieldValues'), text: tx('settings:secretValuesOnlyInSql') },
]

function Inside() {
  const [tab, setTab] = useState<'in' | 'out'>('in')
  const items = tab === 'in' ? INCLUDED : LEFT_OUT
  return (
    <div className="rounded-lg border bg-gray-50/60 p-3">
      <div role="tablist" className="inline-flex rounded-lg bg-white p-0.5 text-xs shadow-soft">
        {([['in', tx('settings:whatsInside')], ['out', tx('settings:leftOutOnPurpose')]] as const).map(([id, label]) => (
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

/** Export everything: queue a ZIP or an SQL file, follow it being built, download a ready one. Owner only. */
export function ExportPanel({ slug }: { slug: string }) {
  const qc = useQueryClient()
  const { data: exports = [], isLoading } = useExports()
  const [busy, setBusy] = useState<string | null>(null)
  const [showOlder, setShowOlder] = useState(false)
  const [confirming, setConfirming] = useState<DataExport | null>(null)
  const start = useMutation({
    mutationFn: (kind: DataExport['kind']) => api.post('/workspace/exports', { kind }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['data-exports'] }); toast.success(tx('settings:exportStartedWellEmailYouWhen')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const latest = exports[0]
  const older = exports.slice(1)
  const working = exports.some((e) => e.status === 'pending' || e.status === 'processing')
  const fileName = (e: DataExport) => `keepit-${slug}-${e.created_at.slice(0, 10)}.${e.kind}`
  const downloadSql = async (e: DataExport, proof: Proof) => saveBlob((await api.post(`/workspace/exports/${e.id}/download`, proof, { responseType: 'blob' })).data, fileName(e))
  const download = async (e: DataExport) => {
    if (e.kind === 'sql') { setConfirming(e); return }
    setBusy(e.id)
    try { await saveFile(`/workspace/exports/${e.id}/download`, fileName(e)) }
    catch (err) { toast.error(errorMessage(err)) }
    finally { setBusy(null) }
  }
  const kindName = (e: DataExport) => e.kind === 'sql' ? tx('settings:sqlFile') : 'ZIP'
  const exportButtons = <>
    <Button size="sm" variant="outline" onClick={() => start.mutate('sql')} loading={start.isPending && start.variables === 'sql'} disabled={working || start.isPending}>
      <Database className="mr-1.5 h-4 w-4" />{tx('settings:sqlFile')}
    </Button>
    <Button size="sm" variant={latest?.status === 'ready' ? 'outline' : 'default'} onClick={() => start.mutate('zip')} loading={start.isPending && start.variables === 'zip'} disabled={working || start.isPending}>
      <FileArchive className="mr-1.5 h-4 w-4" />{tx('settings:everythingAsZip')}
    </Button>
  </>
  return (
    <Panel icon={FileArchive} title={tx('settings:exportAllData')} actions={exportButtons}
      description={tx('settings:exportPanelHint')}>
      <div className="space-y-3">
        {isLoading ? <div className="h-24 animate-pulse rounded-lg bg-gray-100" /> : !latest ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed px-4 py-6 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary"><Download className="h-5 w-5" /></span>
            <p className="mt-2 text-sm font-medium text-gray-900">{tx('settings:noExportYet')}</p>
            <p className="mt-0.5 max-w-sm text-xs text-gray-500">{tx('settings:takeACopyAnyTimeFor')}</p>
          </div>
        ) : (
          <div className={cn('animate-pop-in rounded-lg border p-3', latest.status === 'ready' ? 'border-green-200 bg-green-50/40' : latest.status === 'failed' ? 'border-red-200 bg-red-50/40' : 'bg-white')}>
            <Progress e={latest} />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 max-sm:basis-[70%]">
                <p className="text-sm font-medium text-gray-900">{kindName(latest)} · {latest.requested_by_name ? tx('settings:askedForWhenByRequestedBy', { when: when(latest.created_at), requested_by_name: latest.requested_by_name }) : tx('settings:askedForWhen', { when: when(latest.created_at) })}</p>
                <p className="text-xs text-gray-500">
                  {latest.status === 'ready' ? tx('settings:sizeDownloadableForCountMoreDays', { count: daysLeft(latest.expires_at), size: size(latest.size_bytes) }) : latest.status === 'failed' ? said(latest.error) : tx('settings:youCanLeaveThisPageIt')}
                </p>
              </div>
              {latest.status === 'ready' && (
                <Button size="sm" onClick={() => download(latest)} loading={busy === latest.id}><Download className="mr-1.5 h-4 w-4" />{latest.kind === 'sql' ? tx('settings:downloadSql') : tx('settings:downloadZIP')}</Button>
              )}
              {latest.status === 'failed' && <Button size="sm" variant="outline" onClick={() => start.mutate(latest.kind)} loading={start.isPending}><RotateCcw className="mr-1.5 h-4 w-4" />{tx('settings:tryAgain')}</Button>}
            </div>
            {latest.status === 'ready' && (
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-green-100" title={tx('settings:timeLeftToDownload')}>
                <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${Math.min(100, (daysLeft(latest.expires_at) / 7) * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        <Inside />
        {older.length > 0 && (
          <div>
            <button onClick={() => setShowOlder((v) => !v)} className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900" aria-expanded={showOlder}>
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showOlder && 'rotate-180')} />{tx('settings:earlierExportsCount', { count: older.length })}
            </button>
            {showOlder && (
              <ul className="mt-2 animate-page-in divide-y rounded-lg border">
                {older.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 max-sm:basis-[70%]">
                      <span className="block text-gray-900">{kindName(e)} · {when(e.created_at)}</span>
                      <span className="text-xs text-gray-500">{e.status === 'ready' ? tx('settings:sizeUntilWhen', { size: size(e.size_bytes), when: when(e.expires_at) }) : e.status === 'failed' ? tx('common:failed') : tx('common:preparing')}</span>
                    </span>
                    {e.status === 'ready' && <Button size="sm" variant="ghost" onClick={() => download(e)} loading={busy === e.id}><Download className="h-4 w-4" /><span className="sr-only">{tx('common:download')}</span></Button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {confirming && <ConfirmItsYou action={tx('settings:downloadSql')} onConfirm={(proof) => downloadSql(confirming, proof)} onClose={() => setConfirming(null)}>{tx('settings:sqlHoldsSecrets')}</ConfirmItsYou>}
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
    <Modal title={tx('settings:closeName', { name })} onClose={onClose} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>{tx('common:keepIt')}</Button>
        <Button variant="destructive" disabled={!ready} loading={close.isPending} onClick={() => close.mutate()}>{tx('settings:closeWorkspace')}</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready) close.mutate() }}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-600">
          <li>{tx('settings:nobodyCanUseItFromNow')}</li>
          <li>{tx('settings:everythingInItIsDeletedFor', { days })}</li>
          <li>{tx('settings:untilThenYouCanSignIn')}</li>
        </ul>
        {error && <Notice>{error}</Notice>}
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-gray-900"><Rich k="settings:typeTheWorkspaceNameName" v={{ name }} c={{ b: <b /> }} /></span>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-gray-900">{tx('settings:yourPassword')}</span>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

function Timeline({ days }: { days: number }) {
  const steps = [
    { icon: Lock, title: tx('settings:closedToday'), text: tx('settings:nobodyCanUseItRemindersAnd') },
    { icon: Clock, title: tx('settings:nextDaysDays', { days }), text: tx('settings:signInToReopenItOr') },
    { icon: Trash2, title: tx('settings:dayDays', { days }), text: tx('settings:everythingIsDeletedForGood') },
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
      <TelegramCopies />
      <Panel icon={Trash2} title={tx('settings:dangerZoneCloseWorkspace')} className="border-red-200"
        description={tx('settings:closesNameForEveryoneAtOnce', { name: plan.workspace.name })}
        actions={plan.is_demo ? undefined : <Button size="sm" variant="destructive" onClick={() => setConfirming(true)}>{tx('settings:closeWorkspace')}</Button>}>
        <div className="space-y-3">
          <Timeline days={days} />
          <p className="flex items-start gap-2 text-xs leading-relaxed text-gray-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
            {plan.is_demo ? tx('settings:theDemoWorkspaceCannotBeClosed') : tx('settings:exportYourDataFirstIfYou')}
          </p>
        </div>
      </Panel>
      {confirming && <CloseDialog name={plan.workspace.name} days={days} onClose={() => setConfirming(false)} />}
    </div>
  )
}
