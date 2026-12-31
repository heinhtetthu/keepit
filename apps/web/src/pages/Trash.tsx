import Rich from '@/i18n/Rich'
import { tx, said } from '@/i18n'
import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, Database, FileText, Laptop, RotateCcw, Trash2 } from 'lucide-react'
import api from '@/lib/api'
import { errorMessage, optimistic, writeDate, writeDateTime } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import {
  DataTable, EmptyRows, TableTabs, TableToolbar, TitleCell, clientRows, filterField, filterRows, useTableState,
  type Column, type SortDef,
} from '@/components/data-table'
import { useAuthStore } from '../store/auth'

type Kind = 'record' | 'asset' | 'document' | 'borrow'
/** `id` is unique across kinds (table row key); `item_id` is the item's own. */
interface TrashItem { id: string; item_id: number; kind: Kind; name: string; type: string; deleted_at: string; purge_eligible_at: string | null }
const KINDS: Record<Kind, { label: string; tab: string; icon: typeof FileText; path: (id: number) => string; restore: string; caches: string[] }> = {
  record: { label: tx('common:record'), tab: tx('common:records'), icon: Database, path: (id) => `/records/${id}`, restore: 'record.delete', caches: ['records'] },
  asset: { label: tx('common:asset'), tab: tx('common:assets'), icon: Laptop, path: (id) => `/assets/${id}`, restore: 'asset.delete', caches: ['assets', 'asset', 'employee-overview', 'asset-summary'] },
  document: { label: tx('activity:document'), tab: tx('common:documents'), icon: FileText, path: (id) => `/documents/${id}`, restore: 'document.delete', caches: ['documents'] },
  borrow: { label: tx('activity:borrowEntry'), tab: tx('common:borrows'), icon: ArrowLeftRight, path: (id) => `/borrows/${id}`, restore: 'itlog.manage', caches: ['borrows', 'assets', 'asset'] },
}
interface TrashPage { items: TrashItem[]; total: number; retention_days: number; policy: string }

/* The endpoint only pages, so trash loads whole (up to MAX rows) and is
   searched, filtered, sorted and paged in the browser. */
const MAX_PAGES = 20
const NONE: TrashItem[] = []
async function fetchAll(): Promise<TrashPage> {
  let first: TrashPage | null = null
  const items: TrashItem[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data: TrashPage = (await api.get('/trash', { params: { page, page_size: 200 } })).data
    data.items = data.items.map((r) => ({ ...r, item_id: Number(r.id), id: `${r.kind}:${r.id}` }))
    first ??= data
    items.push(...data.items)
    if (items.length >= data.total || data.items.length === 0) break
  }
  return { ...(first as TrashPage), items }
}

const eligible = (r: TrashItem) => !!r.purge_eligible_at && new Date(r.purge_eligible_at).getTime() <= Date.now()
const get = (r: TrashItem, slug: string): unknown => (slug === 'eligible' ? eligible(r) : (r as unknown as Record<string, unknown>)[slug])

/** Borrow entries have no type of their own; the server repeats what they are. */
const typeOf = (r: TrashItem) => (r.kind === 'borrow' ? KINDS.borrow.label : r.type)

const COLUMNS: Column<TrashItem>[] = [
  { id: 'name', label: tx('common:item'), sort: 'name', locked: true, render: (r) => {
    const Icon = KINDS[r.kind].icon
    return <div className="flex min-w-0 items-center gap-2.5"><Icon className="h-4 w-4 shrink-0 text-gray-400" aria-hidden /><TitleCell title={r.name} sub={`${KINDS[r.kind].label} · ${typeOf(r)}`} /></div>
  } },
  { id: 'kind', label: tx('activity:kind'), sort: 'kind', render: (r) => KINDS[r.kind].label },
  { id: 'type', label: tx('common:type'), sort: 'type', render: (r) => typeOf(r) },
  { id: 'deleted_at', label: tx('activity:deleted'), sort: 'deleted_at', render: (r) => <span className="tabular-nums">{writeDateTime(new Date(r.deleted_at))}</span> },
  { id: 'purge_eligible_at', label: tx('activity:purgeableFrom'), sort: 'purge_eligible_at', render: (r) => (
    r.purge_eligible_at ? <span className={eligible(r) ? 'tabular-nums font-medium text-amber-700' : 'tabular-nums text-gray-500'}>{writeDate(new Date(r.purge_eligible_at))}</span> : <span className="text-gray-400">-</span>) },
]
const SORTS: SortDef[] = [
  { id: 'deleted_at', label: tx('activity:deleted'), kind: 'date' }, { id: 'name', label: tx('common:name') }, { id: 'kind', label: tx('activity:kind') }, { id: 'type', label: tx('common:type') },
  { id: 'purge_eligible_at', label: tx('activity:purgeableFrom'), kind: 'date' },
]
type Tab = 'all' | 'eligible' | Kind

export default function Trash() {
  const user = useAuthStore((s) => s.user)
  const can = useAuthStore((s) => s.hasPermission)
  const client = useQueryClient()
  const t = useTableState({ key: 'trash', defaultSort: 'deleted_at', defaultOrder: 'desc', defaultColumns: ['kind', 'type', 'deleted_at', 'purge_eligible_at'] })
  const [purging, setPurging] = useState<TrashItem | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [confirmation, setConfirmation] = useState('')

  const { data, isLoading, isFetching, error } = useQuery<TrashPage>({ queryKey: ['trash', user?.id, 'all'], queryFn: fetchAll })
  const restore = useMutation({
    mutationFn: (r: TrashItem) => api.post(`${KINDS[r.kind].path(r.item_id)}/restore`),
    ...optimistic<TrashItem>(client, [{ key: ['trash'], update: (old, r) => ({ ...old, items: old.items.filter((x: TrashItem) => x.id !== r.id), total: old.total - 1 }) }],
      (e) => toast.error(errorMessage(e))),
    onSuccess: (_d, r) => {
      for (const k of [...KINDS[r.kind].caches, 'dashboard']) client.invalidateQueries({ queryKey: [k] })
      toast.success(tx('activity:labelRestored', { label: KINDS[r.kind].label }))
    },
  })
  const closePurge = () => { setPurging(null); setPassword(''); setCode(''); setConfirmation('') }
  const purge = useMutation({
    mutationFn: () => api.post(`/records/${purging!.item_id}/purge`, { password, code }),
    onSuccess: () => { closePurge(); client.invalidateQueries({ queryKey: ['trash'] }); toast.success(tx('activity:recordPermanentlyDeleted')) },
    onError: (e: any) => toast.error(e.response?.data?.error?.message || tx('activity:purgeFailedARecentVerifiedBackup')),
  })

  const all = data?.items ?? NONE
  // With no recovery window (the default) every trashed record can be purged, so the window tab, filter and column go away.
  const windowed = (data?.retention_days ?? 0) > 0
  const fields = useMemo(() => [
    filterField('type', tx('common:type'), 'select', [...new Set(all.map((r) => r.type))].sort()),
    filterField('deleted_at', tx('activity:deleted'), 'date'),
    ...(windowed ? [filterField('eligible', tx('activity:pastTheRecoveryWindow'), 'boolean')] : []),
  ], [all, windowed])
  const tabs = useMemo(() => {
    const base = filterRows(all, t.filters, fields, get)
    return [
      { id: 'all', label: tx('common:all'), count: base.length },
      ...(Object.keys(KINDS) as Kind[]).filter((k) => all.some((r) => r.kind === k)).map((k) => ({ id: k, label: KINDS[k].tab, count: base.filter((r) => r.kind === k).length })),
      ...(windowed ? [{ id: 'eligible', label: tx('activity:readyToPurge'), count: base.filter(eligible).length, tone: 'text-amber-700' }] : []),
    ]
  }, [all, t.filters, fields, windowed])
  const tab = (tabs.some((x) => x.id === t.tab) ? t.tab : 'all') as Tab
  const columns = windowed ? COLUMNS : COLUMNS.filter((c) => c.id !== 'purge_eligible_at')
  const view = clientRows(tab === 'all' ? all : all.filter((r) => (tab === 'eligible' ? eligible(r) : r.kind === tab)), t, fields, get, (r) => `${r.name} ${r.type} ${KINDS[r.kind].label}`)
  const canRestore = Object.values(KINDS).some((k) => can(k.restore))

  const rowMenu = (r: TrashItem) => (
    <RowMenu items={[
      { label: tx('common:restore'), icon: <RotateCcw />, onSelect: () => restore.mutate(r), hidden: !can(KINDS[r.kind].restore) },
      { label: tx('activity:deletePermanently'), icon: <Trash2 />, danger: true, divider: true, hidden: r.kind !== 'record' || !user?.is_superuser || !eligible(r), onSelect: () => { closePurge(); setPurging(r) } },
    ]} />
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {data && <p className="shrink-0 text-xs text-gray-500">{said(data.policy)}</p>}

      {tabs.length > 2 && <TableTabs tabs={tabs} value={tab} onChange={t.setTab} />}

      <TableToolbar state={t} searchPlaceholder={tx('activity:nameKindOrType')} filterFields={fields} sorts={windowed ? SORTS : SORTS.filter((x) => x.id !== 'purge_eligible_at')} columns={columns} />

      <DataTable rows={view.rows} rowKey={(r) => r.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading} fetching={isFetching && !isLoading} error={error ? `Trash could not load. ${errorMessage(error)}` : null}
        actions={canRestore || user?.is_superuser ? rowMenu : undefined}
        empty={<EmptyRows icon={<Trash2 className="h-9 w-9" />} title={all.length ? tx('activity:nothingMatches') : tx('common:trashIsEmpty')} hint={all.length ? tx('common:tryAnotherTabOrClearThe') : undefined} />}
        pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('activity:items') }} />

      {purging && (
        <Modal title={tx('common:deletePermanently')} subtitle={`${purging.name} (${purging.type})`} onClose={closePurge} footer={<>
          <Button variant="outline" onClick={closePurge}>{tx('common:cancel')}</Button>
          <Button variant="destructive" disabled={confirmation !== purging.name || !password || purge.isPending} loading={purge.isPending} onClick={() => purge.mutate()}>
            {purge.isPending ? tx('common:deleting') : tx('activity:permanentlyDelete')}</Button>
        </>}>
          <div className="space-y-3 text-sm">
            <p className="text-gray-600">{tx('activity:purgingRemovesTheRecordsValuesRenewal')}</p>
            <p><Rich k="activity:typeNameToConfirm" v={{ name: purging.name }} c={{ strong: <strong /> }} /></p>
            <Input aria-label={tx('activity:recordNameConfirmation')} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            <Input type="password" autoComplete="current-password" aria-label={tx('activity:purgePassword')} placeholder={tx('common:currentPassword')} value={password} onChange={(e) => setPassword(e.target.value)} />
            <Input autoComplete="one-time-code" aria-label={tx('activity:purgeAuthenticatorCode')} placeholder={tx('activity:authenticatorCodeIfEnabled')} value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
        </Modal>
      )}
    </div>
  )
}
