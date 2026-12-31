import { tx, shown, shownOptions } from '@/i18n'
import CsvTransfer from '@/components/CsvTransfer'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useRememberedParams } from '@/lib/session-state'
import { ArrowLeftRight, ClipboardCheck, CornerDownLeft, ExternalLink, Pencil, Plus, RotateCcw, Trash2, Wrench } from 'lucide-react'
import {
  BODY_CONDITIONS, REPAIR_STATUSES, errorMessage, formatDate, formatMoney, dropFrom, useAssetMutation, useBorrows, useEmployees,
  useMaintenanceLog, useReference, useRepairLog, type Borrow, type LogEntry, type Maintenance, type Repair,
} from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import { BorrowDialog, LogForAssetDialog, MaintenanceDialog, RepairDialog, ReturnDialog } from '@/components/assets/ActionDialogs'
import { useCan, useConfirm } from '@/components/assets/shared'
import {
  DataTable, EmptyRows, MoreMenu, TableTabs, TableToolbar, TitleCell, csv, filterField, range, yesNo, useTableState,
  type Column, type SortDef,
} from '@/components/data-table'
import type { FilterState } from '@/components/FilterBar'
import { cn } from '@/lib/utils'

/* IT Logs: lending, repairs and maintenance across every asset. Laid out like
   Employees: a header with a section switcher, then status tabs, one toolbar
   (search, filters, actions) and the table. */

type Section = 'borrows' | 'repairs' | 'maintenance'
type RepairRow = LogEntry<Repair>
type MaintRow = LogEntry<Maintenance>

const dash = <span className="text-gray-400">-</span>
const day = (iso?: string | null) => (iso ? <span className="tabular-nums">{formatDate(iso)}</span> : dash)
const NO_ASSET = '__none__'
const OK = ['Good', 'Done', 'Not Applicable']
const issuesOf = (m: MaintRow) => (m.components ?? []).filter((c) => !OK.includes(c.status))
const assetLink = (id: number, label: ReactNode) => (
  <Link className="hover:text-primary hover:underline" to={`/assets/${id}`} onClick={(e) => e.stopPropagation()}>{label}</Link>
)

const SECTIONS: { key: Section; label: string; icon: typeof Wrench; title: string; description: string }[] = [
  { key: 'borrows', label: tx('logs:lending'), icon: ArrowLeftRight, title: tx('logs:lending'), description: tx('logs:itemsLentToPeopleIncludingTemporary') },
  { key: 'repairs', label: tx('common:repairs'), icon: Wrench, title: tx('common:repairs'), description: tx('logs:devicesSentForRepairWithThe') },
  { key: 'maintenance', label: tx('common:maintenance'), icon: ClipboardCheck, title: tx('common:maintenance'), description: tx('logs:routineDeviceChecksAndAnythingThey') },
]

export default function ITLogs() {
  const [sp, setSp] = useSearchParams()
  useRememberedParams('it-logs', ['tab'])
  const section = (SECTIONS.some((x) => x.key === sp.get('tab')) ? sp.get('tab') : 'borrows') as Section
  const current = SECTIONS.find((x) => x.key === section)!
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:basis-full">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><current.icon className="h-5 w-5 text-gray-600" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{current.title}</h1>
            <p className="truncate text-sm text-gray-500">{current.description}</p>
          </div>
        </div>
        <div role="tablist" aria-label={tx('logs:itLog')} className="flex rounded-lg bg-gray-100 p-1 text-sm max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center">
          {SECTIONS.map((x) => (
            <button key={x.key} role="tab" aria-selected={section === x.key} onClick={() => setSp({ tab: x.key }, { replace: true })}
              className={cn('press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-medium', section === x.key ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-800')}>
              <x.icon className="hidden h-3.5 w-3.5 sm:block" />{x.label}
            </button>
          ))}
        </div>
      </div>
      <div key={section} className="flex min-h-0 flex-1 animate-page-in flex-col gap-4">
        {section === 'borrows' && <Borrows />}
        {section === 'repairs' && <Repairs />}
        {section === 'maintenance' && <MaintenanceLog />}
      </div>
    </div>
  )
}

/** Asset type choices for filters, from reference data. */
function useTypeNames() {
  const { data: ref } = useReference()
  return useMemo(() => ({ types: (ref?.asset_type ?? []).map((r) => r.name), vendors: (ref?.vendor ?? []).map((r) => r.name) }), [ref])
}

// ------------------------------------------------------------------ borrows
const BORROW_TABS = [
  { id: 'out', label: tx('logs:out'), status: 'open' },
  { id: 'overdue', label: tx('common:overdue'), status: 'overdue', tone: 'text-red-700' },
  { id: 'loaners', label: tx('logs:loaners'), status: 'open', kind: 'loaner' },
  { id: 'returned', label: tx('logs:returned'), status: 'returned' },
  { id: 'all', label: tx('common:all'), status: undefined },
] as const
const BORROW_STATUS = [{ value: 'open', label: tx('logs:out') }, { value: 'overdue', label: tx('common:overdue') }, { value: 'returned', label: tx('logs:returned') }]

function BorrowStatus({ b }: { b: Borrow }) {
  if (b.returned_date) return <Badge variant="outline" className="border-gray-200 bg-gray-50 font-medium text-gray-600">{tx('logs:returned')}</Badge>
  if (b.overdue) return <Badge variant="outline" className="border-red-200 bg-red-50 font-medium text-red-700">{tx('common:overdue')}</Badge>
  return <Badge variant="outline" className="border-violet-200 bg-violet-50 font-medium text-violet-700">{tx('logs:out')}</Badge>
}

const BORROW_COLUMNS: Column<Borrow>[] = [
  { id: 'item', label: tx('common:item'), sort: 'item_name', locked: true, render: (b) => (
    <TitleCell title={b.asset_id ? assetLink(b.asset_id, b.item_name) : b.item_name} sub={b.serial_number ?? (b.asset_id ? undefined : tx('logs:notAnAsset'))} />) },
  { id: 'asset_type', label: tx('common:type'), sort: 'asset_type', render: (b) => b.asset_type || dash },
  { id: 'borrower', label: tx('logs:borrower'), sort: 'borrower_name', render: (b) => b.employee_id
    ? <Link className="hover:text-primary hover:underline" to={`/employees/${b.employee_id}`} onClick={(e) => e.stopPropagation()}>{b.borrower_name}</Link> : b.borrower_name },
  { id: 'status', label: tx('common:status'), render: (b) => <BorrowStatus b={b} /> },
  { id: 'reason', label: tx('logs:kind'), render: (b) => b.kind === 'loaner'
    ? <span className="inline-flex items-center gap-1.5"><Badge variant="outline" className="border-sky-200 bg-sky-50 font-medium text-sky-700">{tx('logs:loaner')}</Badge>
      {b.covers_asset_id && <Link className="truncate text-xs text-gray-500 hover:text-primary hover:underline" to={`/assets/${b.covers_asset_id}`} onClick={(e) => e.stopPropagation()}>{tx('logs:forCoversAssetName', { covers_asset_name: b.covers_asset_name })}</Link>}</span>
    : <span className="text-gray-500">{tx('common:borrow')}</span> },
  { id: 'borrowed', label: tx('common:borrowed'), sort: 'borrowed_date', render: (b) => day(b.borrowed_date) },
  { id: 'due', label: tx('common:due'), sort: 'expected_return_date', render: (b) => b.expected_return_date
    ? <span className={cn('tabular-nums', b.overdue ? 'font-medium text-red-700' : 'text-gray-700')}>{formatDate(b.expected_return_date)}</span> : dash },
  { id: 'returned', label: tx('logs:returned'), sort: 'returned_date', render: (b) => day(b.returned_date) },
  { id: 'notes', label: tx('common:notes'), render: (b) => b.notes ? <span className="block max-w-[18rem] truncate text-gray-600" title={b.notes}>{b.notes}</span> : dash },
  { id: 'created_at', label: tx('common:logged'), sort: 'created_at', render: (b) => day(b.created_at) },
]
const BORROW_SORTS: SortDef[] = [
  { id: 'borrowed_date', label: tx('logs:borrowedDate'), kind: 'date' }, { id: 'expected_return_date', label: tx('common:dueDate'), kind: 'date' },
  { id: 'returned_date', label: tx('logs:returnedDate'), kind: 'date' }, { id: 'item_name', label: tx('common:item') }, { id: 'borrower_name', label: tx('logs:borrower') },
  { id: 'asset_type', label: tx('common:type') }, { id: 'created_at', label: tx('logs:recentlyLogged'), kind: 'date' },
]

function borrowParams(f: FilterState) {
  const b = range(f.borrowed_date), d = range(f.expected_return_date), r = range(f.returned_date)
  return {
    status: csv(f.status), employee_ids: csv(f.borrower), asset_type: csv(f.asset_type), kind: csv(f.kind),
    borrowed_from: b.from, borrowed_to: b.to, due_from: d.from, due_to: d.to, returned_from: r.from, returned_to: r.to,
  }
}

function Borrows() {
  const can = useCan()
  const navigate = useNavigate()
  const manage = can('itlog.manage')
  const t = useTableState({ key: 'borrows', defaultTab: 'out', defaultSort: 'borrowed_date', defaultOrder: 'desc',
    defaultColumns: ['asset_type', 'borrower', 'status', 'reason', 'borrowed', 'due', 'returned'] })
  const trash = !!t.extras.trash
  const { types } = useTypeNames()
  const { data: employees = [] } = useEmployees(true)
  const fields = useMemo(() => [
    filterField('status', tx('common:status'), 'select', BORROW_STATUS),
    filterField('kind', tx('logs:kind'), 'select', [{ value: 'borrow', label: tx('common:borrow') }, { value: 'loaner', label: tx('logs:loaner') }]),
    filterField('borrower', tx('logs:borrower'), 'select', employees.map((e) => ({ value: String(e.id), label: e.active ? e.name : tx('common:nameInactive', { name: e.name }) }))),
    filterField('asset_type', tx('logs:itemType'), 'select', [...types, { value: NO_ASSET, label: tx('logs:otherItem') }]),
    filterField('borrowed_date', 'Borrowed', 'date'),
    filterField('expected_return_date', tx('common:due'), 'date'),
    filterField('returned_date', 'Returned', 'date'),
  ], [employees, types])

  const tab = BORROW_TABS.find((x) => x.id === t.tab) ?? BORROW_TABS[0]
  const panel = borrowParams(t.filters)
  const { data, isLoading, isFetching, error } = useBorrows({
    ...panel, ...(tab.status ? { status: tab.status } : {}), ...('kind' in tab ? { kind: tab.kind } : {}), q: t.search || undefined, deleted: trash || undefined,
    page: t.page, page_size: t.pageSize, sort: t.sort, order: t.order,
  })
  const counts = {
    out: useBorrows({ status: 'open', page_size: 1 }).data?.total,
    overdue: useBorrows({ status: 'overdue', page_size: 1 }).data?.total,
    loaners: useBorrows({ status: 'open', kind: 'loaner', page_size: 1 }).data?.total,
    returned: useBorrows({ status: 'returned', page_size: 1 }).data?.total,
    all: useBorrows({ page_size: 1 }).data?.total,
  }
  const items = data?.items ?? []
  const [dialog, setDialog] = useState<null | { kind: 'add' } | { kind: 'edit' | 'return'; row: Borrow }>(null)
  const del = useAssetMutation((a, id: number) => a.borrows.remove(id), dropFrom((id: number) => id, 'borrows'))
  const restore = useAssetMutation((a, id: number) => a.borrows.restore(id), dropFrom((id: number) => id, 'borrows'))
  const { confirm, dialog: confirmDialog } = useConfirm()
  const filtered = !!t.search || Object.keys(t.filters).length > 0 || tab.id !== 'all'

  const rowMenu = (b: Borrow): ReactNode => manage && (
    <RowMenu items={trash ? [
      { label: tx('common:restore'), icon: <RotateCcw />, onSelect: () => restore.mutate(b.id, { onSuccess: () => toast.success(tx('logs:entryRestored')), onError: (e) => toast.error(errorMessage(e)) }) },
    ] : [
      { label: tx('logs:return2'), icon: <CornerDownLeft />, hidden: !!b.returned_date, onSelect: () => setDialog({ kind: 'return', row: b }) },
      { label: tx('common:edit'), icon: <Pencil />, onSelect: () => setDialog({ kind: 'edit', row: b }) },
      { label: tx('logs:openAsset'), icon: <ExternalLink />, hidden: !b.asset_id, onSelect: () => navigate(`/assets/${b.asset_id}`) },
      { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, onSelect: () => confirm(tx('logs:deleteBorrowEntry'), tx('logs:deleteThisEntryYouCanRestore'), () => del.mutateAsync(b.id).then(() => toast.success(tx('logs:entryDeleted'))), tx('common:delete')) },
    ]} />
  )

  return (
    <>
      {trash
        ? <div><Button variant="outline" size="sm" onClick={() => t.setExtra('trash', false)}>{tx('logs:backToLending')}</Button></div>
        : <TableTabs tabs={BORROW_TABS.map((x) => ({ id: x.id, label: x.label, count: counts[x.id], tone: 'tone' in x ? x.tone : undefined }))} value={t.tab} onChange={t.setTab} />}
      <TableToolbar state={t} searchPlaceholder={tx('logs:searchItemsOrPeople')} filterFields={fields} sorts={BORROW_SORTS} columns={BORROW_COLUMNS}
        more={manage ? <MoreMenu toggles={[{ id: 'trash', label: tx('logs:showDeleted'), value: trash, onChange: (v) => t.setExtra('trash', v) }]} /> : undefined}
        actions={manage && !trash && <Button size="sm" onClick={() => setDialog({ kind: 'add' })}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:lendItem')}</span></Button>} />
      <DataTable rows={items} rowKey={(b) => b.id} columns={BORROW_COLUMNS} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading && !data} fetching={isFetching} error={error ? errorMessage(error) : null}
        onRowClick={manage && !trash ? (b) => setDialog({ kind: 'edit', row: b }) : undefined}
        rowClassName={(b) => !trash && b.overdue && 'bg-red-50/40'} actions={rowMenu}
        empty={<EmptyRows icon={<ArrowLeftRight className="h-9 w-9" />} title={trash ? tx('logs:nothingDeleted') : tx('common:nothingHere')}
          hint={!trash && filtered ? tx('common:tryAnotherTabOrClearThe') : manage ? tx('logs:useLendItemToRecordSomething') : undefined} />}
        pager={{ page: t.page, pages: data?.total_pages ?? 1, total: data?.total ?? 0, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('logs:entries') }} />
      {dialog?.kind === 'add' && <BorrowDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <BorrowDialog borrow={dialog.row} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'return' && <ReturnDialog borrow={dialog.row} onClose={() => setDialog(null)} />}
      {confirmDialog}
    </>
  )
}

// ------------------------------------------------------------------ repairs
const REPAIR_TABS = [
  { id: 'all', label: tx('common:all'), status: undefined },
  { id: 'open', label: tx('common:inProgress'), status: 'In Progress', tone: 'text-amber-700' },
  { id: 'complete', label: tx('common:done'), status: 'Complete' },
] as const

const REPAIR_COLUMNS: Column<RepairRow>[] = [
  { id: 'asset', label: tx('common:asset'), sort: 'asset', locked: true, render: (r) => <TitleCell title={assetLink(r.asset_id, r.asset_name)} sub={r.serial_number ?? undefined} /> },
  { id: 'asset_type', label: tx('common:type'), sort: 'asset_type', render: (r) => r.asset_type || dash },
  { id: 'date', label: tx('common:date'), sort: 'date', render: (r) => day(r.repair_date) },
  { id: 'issue', label: tx('logs:issue'), sort: 'issue', render: (r) => <span className="block max-w-[20rem] truncate" title={r.issue}>{r.issue}</span> },
  { id: 'vendor', label: tx('common:repairShop'), sort: 'vendor', render: (r) => r.vendor || dash },
  { id: 'cost', label: tx('common:cost'), sort: 'cost', align: 'right', render: (r) => r.cost != null ? <span className="tabular-nums">{formatMoney(r.cost, r.currency)}</span> : dash },
  { id: 'status', label: tx('common:status'), sort: 'status', render: (r) => r.status === 'Complete'
    ? <Badge variant="outline" className="border-green-200 bg-green-50 font-medium text-green-700">{tx('common:done')}</Badge>
    : <Badge variant="outline" className="border-amber-200 bg-amber-50 font-medium text-amber-700">{tx('common:inProgress')}</Badge> },
  { id: 'warranty', label: tx('common:warranty'), render: (r) => r.warranty || dash },
  { id: 'notes', label: tx('common:notes'), render: (r) => r.notes ? <span className="block max-w-[18rem] truncate text-gray-600" title={r.notes}>{r.notes}</span> : dash },
  { id: 'created_at', label: tx('common:logged'), sort: 'created_at', render: (r) => day(r.created_at) },
]
const REPAIR_SORTS: SortDef[] = [
  { id: 'date', label: tx('logs:repairDate'), kind: 'date' }, { id: 'asset', label: tx('common:asset') }, { id: 'asset_type', label: tx('common:type') },
  { id: 'issue', label: tx('logs:issue') }, { id: 'vendor', label: tx('common:vendor') }, { id: 'cost', label: tx('common:cost'), kind: 'number' },
  { id: 'status', label: tx('common:status') }, { id: 'created_at', label: tx('logs:recentlyLogged'), kind: 'date' },
]

function Repairs() {
  const can = useCan()
  const navigate = useNavigate()
  const manage = can('itlog.manage')
  const t = useTableState({ key: 'repairs', defaultTab: 'all', defaultSort: 'date', defaultOrder: 'desc',
    defaultColumns: ['asset_type', 'date', 'issue', 'vendor', 'cost', 'status'] })
  const { types, vendors } = useTypeNames()
  const fields = useMemo(() => [
    filterField('status', tx('common:status'), 'select', shownOptions(REPAIR_STATUSES)),
    filterField('vendor', tx('common:repairShop'), 'select', vendors),
    filterField('asset_type', tx('common:assetType'), 'select', types),
    filterField('date', tx('logs:repairDate'), 'date'),
    filterField('cost', tx('common:cost'), 'currency'),
  ], [types, vendors])
  const tab = REPAIR_TABS.find((x) => x.id === t.tab) ?? REPAIR_TABS[0]
  const when = range(t.filters.date)
  const { data, isLoading, isFetching, error } = useRepairLog({
    status: tab.status ?? csv(t.filters.status), vendor: csv(t.filters.vendor), asset_type: csv(t.filters.asset_type),
    date_from: when.from, date_to: when.to, cost_min: t.filters.cost?.gte, cost_max: t.filters.cost?.lte,
    q: t.search || undefined, page: t.page, page_size: t.pageSize, sort: t.sort, order: t.order,
  })
  const counts = {
    open: useRepairLog({ status: 'In Progress', page_size: 1 }).data?.total,
    complete: useRepairLog({ status: 'Complete', page_size: 1 }).data?.total,
    all: useRepairLog({ page_size: 1 }).data?.total,
  }
  const items = (data?.items ?? []) as RepairRow[]
  const [editing, setEditing] = useState<RepairRow | null>(null)
  const [adding, setAdding] = useState(false)
  const del = useAssetMutation((a, r: RepairRow) => a.assets.deleteRepair(r.asset_id, r.id), dropFrom((r: RepairRow) => r.id, 'repair-log'))
  const { confirm, dialog: confirmDialog } = useConfirm()

  const rowMenu = (r: RepairRow): ReactNode => (
    <RowMenu items={[
      { label: tx('common:edit'), icon: <Pencil />, hidden: !manage, onSelect: () => setEditing(r) },
      { label: tx('logs:openAsset'), icon: <ExternalLink />, onSelect: () => navigate(`/assets/${r.asset_id}`) },
      { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, hidden: !manage, onSelect: () => confirm(tx('common:deleteRepair'), tx('logs:deleteThisRepairOfAssetName', { asset_name: r.asset_name }), () => del.mutateAsync(r).then(() => toast.success(tx('logs:repairDeleted'))), tx('common:delete')) },
    ]} />
  )
  return (
    <>
      <TableTabs tabs={REPAIR_TABS.map((x) => ({ id: x.id, label: x.label, count: counts[x.id], tone: 'tone' in x ? x.tone : undefined }))} value={t.tab} onChange={t.setTab} />
      <TableToolbar state={t} searchPlaceholder={tx('logs:searchAssetsIssuesOrShops')} filterFields={fields} sorts={REPAIR_SORTS} columns={REPAIR_COLUMNS}
        actions={<>
          <CsvTransfer base="/assets/repairs" noun={tx('logs:repairs')} canImport={manage} invalidate={[['repair-log'], ['asset']]}
            columns={['asset_serial', 'asset_id', 'repair_date', 'issue', 'status', 'cost', 'currency', 'vendor', 'warranty', 'notes']}
            example="ABC123,,2026-02-03,Battery replaced,Complete,85,USD,Fixit Shop,6 months," />
          {manage && <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:logRepair')}</span></Button>}
        </>} />
      <DataTable rows={items} rowKey={(r) => r.id} columns={REPAIR_COLUMNS} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading && !data} fetching={isFetching} error={error ? errorMessage(error) : null}
        onRowClick={manage ? setEditing : (r) => navigate(`/assets/${r.asset_id}`)} actions={rowMenu}
        empty={<EmptyRows icon={<Wrench className="h-9 w-9" />} title={tx('common:nothingHere')} hint={manage ? tx('logs:useLogRepairWhenADevice') : undefined} />}
        pager={{ page: t.page, pages: data?.total_pages ?? 1, total: data?.total ?? 0, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('logs:repairs') }} />
      {editing && <RepairDialog asset={{ id: editing.asset_id, display_name: editing.asset_name }} repair={editing} onClose={() => setEditing(null)} />}
      {adding && <LogForAssetDialog kind="repair" onClose={() => setAdding(false)} />}
      {confirmDialog}
    </>
  )
}

// -------------------------------------------------------------- maintenance
const MAINT_TABS = [
  { id: 'all', label: tx('common:all'), issues: undefined },
  { id: 'issues', label: tx('logs:withIssues'), issues: 'true', tone: 'text-amber-700' },
  { id: 'clean', label: tx('logs:allGood'), issues: 'false' },
] as const

const MAINT_COLUMNS: Column<MaintRow>[] = [
  { id: 'asset', label: tx('common:asset'), sort: 'asset', locked: true, render: (m) => <TitleCell title={assetLink(m.asset_id, m.asset_name)} sub={m.serial_number ?? undefined} /> },
  { id: 'asset_type', label: tx('common:type'), sort: 'asset_type', render: (m) => m.asset_type || dash },
  { id: 'date', label: tx('common:date'), sort: 'date', render: (m) => day(m.maintenance_date) },
  { id: 'body', label: tx('common:condition'), sort: 'body_condition', render: (m) => m.body_condition },
  { id: 'os', label: tx('logs:os'), sort: 'operating_system', render: (m) => m.operating_system || dash },
  { id: 'issues', label: tx('logs:issues'), render: (m) => {
    const list = issuesOf(m)
    if (!list.length) return <span className="text-gray-500">{tx('common:none')}</span>
    const text = list.map((c) => `${c.component}: ${shown(c.status)}`).join(', ')
    return <span className="block max-w-[20rem] truncate text-amber-700" title={text}>{text}</span>
  } },
  { id: 'notes', label: tx('common:notes'), render: (m) => m.notes ? <span className="block max-w-[18rem] truncate text-gray-600" title={m.notes}>{m.notes}</span> : dash },
  { id: 'created_at', label: tx('common:logged'), sort: 'created_at', render: (m) => day(m.created_at) },
]
const MAINT_SORTS: SortDef[] = [
  { id: 'date', label: tx('logs:maintenanceDate'), kind: 'date' }, { id: 'asset', label: tx('common:asset') }, { id: 'asset_type', label: tx('common:type') },
  { id: 'body_condition', label: tx('common:bodyCondition') }, { id: 'operating_system', label: tx('common:operatingSystem') }, { id: 'created_at', label: tx('logs:recentlyLogged'), kind: 'date' },
]

function MaintenanceLog() {
  const can = useCan()
  const navigate = useNavigate()
  const manage = can('itlog.manage')
  const t = useTableState({ key: 'maintenance', defaultTab: 'all', defaultSort: 'date', defaultOrder: 'desc',
    defaultColumns: ['asset_type', 'date', 'body', 'os', 'issues'] })
  const { types } = useTypeNames()
  const fields = useMemo(() => [
    filterField('issues', tx('logs:hasIssues'), 'boolean'),
    filterField('body_condition', tx('common:condition'), 'select', shownOptions(BODY_CONDITIONS)),
    filterField('asset_type', tx('common:assetType'), 'select', types),
    filterField('date', tx('logs:maintenanceDate'), 'date'),
  ], [types])
  const tab = MAINT_TABS.find((x) => x.id === t.tab) ?? MAINT_TABS[0]
  const when = range(t.filters.date)
  const { data, isLoading, isFetching, error } = useMaintenanceLog({
    issues: tab.issues ?? yesNo(t.filters.issues), body_condition: csv(t.filters.body_condition), asset_type: csv(t.filters.asset_type),
    date_from: when.from, date_to: when.to, q: t.search || undefined, page: t.page, page_size: t.pageSize, sort: t.sort, order: t.order,
  })
  const counts = {
    all: useMaintenanceLog({ page_size: 1 }).data?.total,
    issues: useMaintenanceLog({ issues: 'true', page_size: 1 }).data?.total,
    clean: useMaintenanceLog({ issues: 'false', page_size: 1 }).data?.total,
  }
  const items = (data?.items ?? []) as MaintRow[]
  const [editing, setEditing] = useState<MaintRow | null>(null)
  const [adding, setAdding] = useState(false)
  const del = useAssetMutation((a, m: MaintRow) => a.assets.deleteMaintenance(m.asset_id, m.id), dropFrom((m: MaintRow) => m.id, 'maintenance-log'))
  const { confirm, dialog: confirmDialog } = useConfirm()

  const rowMenu = (m: MaintRow): ReactNode => (
    <RowMenu items={[
      { label: tx('common:edit'), icon: <Pencil />, hidden: !manage, onSelect: () => setEditing(m) },
      { label: tx('logs:openAsset'), icon: <ExternalLink />, onSelect: () => navigate(`/assets/${m.asset_id}`) },
      { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, hidden: !manage, onSelect: () => confirm(tx('logs:deleteMaintenanceEntry'), tx('logs:deleteThisMaintenanceEntryForAsset', { asset_name: m.asset_name }), () => del.mutateAsync(m).then(() => toast.success(tx('logs:entryDeleted'))), tx('common:delete')) },
    ]} />
  )
  return (
    <>
      <TableTabs tabs={MAINT_TABS.map((x) => ({ id: x.id, label: x.label, count: counts[x.id], tone: 'tone' in x ? x.tone : undefined }))} value={t.tab} onChange={t.setTab} />
      <TableToolbar state={t} searchPlaceholder={tx('logs:searchAssetsOrNotes')} filterFields={fields} sorts={MAINT_SORTS} columns={MAINT_COLUMNS}
        actions={<>
          <CsvTransfer base="/assets/maintenance" noun={tx('logs:maintenanceChecks')} canImport={manage} invalidate={[['maintenance-log'], ['asset']]}
            columns={['asset_serial', 'asset_id', 'maintenance_date', 'body_condition', 'operating_system', 'asset_status', 'components', 'notes']}
            example="ABC123,,2026-03-01,Good,Windows 11 Pro,Operational,RAM=Good; Battery=Good; Windows Updates=Done," />
          {manage && <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:logMaintenance')}</span></Button>}
        </>} />
      <DataTable rows={items} rowKey={(m) => m.id} columns={MAINT_COLUMNS} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading && !data} fetching={isFetching} error={error ? errorMessage(error) : null}
        onRowClick={manage ? setEditing : (m) => navigate(`/assets/${m.asset_id}`)} actions={rowMenu}
        empty={<EmptyRows icon={<ClipboardCheck className="h-9 w-9" />} title={tx('common:nothingHere')} hint={manage ? tx('logs:useLogMaintenanceAfterCheckingA') : undefined} />}
        pager={{ page: t.page, pages: data?.total_pages ?? 1, total: data?.total ?? 0, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('logs:entries') }} />
      {editing && <MaintenanceDialog asset={{ id: editing.asset_id, display_name: editing.asset_name, asset_type: editing.asset_type ?? '' }} entry={editing} onClose={() => setEditing(null)} />}
      {adding && <LogForAssetDialog kind="maintenance" onClose={() => setAdding(false)} />}
      {confirmDialog}
    </>
  )
}
