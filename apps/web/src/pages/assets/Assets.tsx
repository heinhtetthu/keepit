import { tx, shown, shownOptions, locale } from '@/i18n'
import Rich from '@/i18n/Rich'
import { useDefaultCurrency } from '@/components/CurrencyInput'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, Download, FileUp, Laptop, MessageSquare, Pencil, Plus, Trash2, Upload, UserMinus, UserPlus } from 'lucide-react'
import {
  ASSIGNMENT_STATUSES, CONDITION_STATUSES, DEFAULT_SPEC_KEYS, csvToObjects, errorMessage, formatDate, daysUntil, specLabel, useApi,
  dropFrom, useAssetMutation, useAssets, useAssetTabCounts, useEmployees, useReference, type Asset, type AssetCreate,
} from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import { UploadDialog } from '@/components/documents/DocumentDialogs'
import { DiscussionDialog } from '@/components/collab/Discussion'
import { toast } from '@/components/ui/toaster'
import AssetFormDialog from '@/components/assets/AssetFormDialog'
import { AssignDialog, ReasonPicker, UnassignDialog, WriteOffDialog } from '@/components/assets/ActionDialogs'
import { AssignmentBadge, ConditionBadge, Field, useCan, useConfirm } from '@/components/assets/shared'
import {
  DataTable, EmptyRows, MoreMenu, TableTabs, TableToolbar, TitleCell, choices, csv, filterField, range, useTableState, yesNo,
  type Column, type SortDef, type TableSnapshot,
} from '@/components/data-table'
import { cn } from '@/lib/utils'
import { bookValue, lifecycleStage } from '@/lib/lifecycle'
import type { FilterState } from '@/components/FilterBar'

/* Reference list page for the shared data-table kit: preset tabs, filter
   side panel, sort, columns, saved views and the ⋮ switches. */

type Tab = 'all' | 'assigned' | 'available' | 'borrowed' | 'repair_needed' | 'in_repair' | 'warranty' | 'replace' | 'written_off'
type Counts = NonNullable<ReturnType<typeof useAssetTabCounts>['data']>
const TABS: { id: Tab; label: string; count: keyof Counts; tone?: string; params: Record<string, string> }[] = [
  { id: 'all', label: tx('common:all'), count: 'total', params: {} },
  { id: 'assigned', label: tx('assets:inUse'), count: 'assigned', params: { assignment_status: 'Assigned' } },
  { id: 'available', label: tx('assets:available'), count: 'available', params: { assignment_status: 'Unassigned', condition_status: 'Operational' } },
  { id: 'borrowed', label: tx('common:borrowed'), count: 'borrowed', params: { assignment_status: 'Borrowed' } },
  { id: 'repair_needed', label: tx('assets:repairNeeded'), count: 'repair_needed', tone: 'text-orange-700', params: { condition_status: 'Repair Needed' } },
  { id: 'in_repair', label: tx('assets:inRepair'), count: 'in_repair', tone: 'text-amber-700', params: { condition_status: 'In Repair' } },
  { id: 'warranty', label: tx('assets:warrantyEnding'), count: 'warranty_expiring', tone: 'text-amber-700', params: { warranty: 'expiring' } },
  { id: 'replace', label: tx('assets:replaceSoon'), count: 'replacement_due', tone: 'text-amber-700', params: { lifecycle: 'due,soon' } },
  { id: 'written_off', label: tx('assets:writtenOff'), count: 'written_off', params: { condition_status: 'Written-Off' } },
]
const WARRANTY = [{ value: 'active', label: tx('common:active') }, { value: 'expiring', label: tx('assets:endingIn90Days') }, { value: 'expired', label: tx('common:expired') }, { value: 'none', label: tx('assets:noWarranty') }]

/** Logs an asset can be filtered and sorted by the length of. */
const HISTORY = [
  { id: 'assignments', label: tx('assets:timesAssigned'), help: tx('assets:everyoneWhoHadItTheCurrent') },
  { id: 'repairs', label: tx('common:repairs'), help: tx('assets:entriesInTheRepairLog') },
  { id: 'maintenance', label: tx('common:maintenanceChecks'), help: tx('assets:entriesInTheMaintenanceLog') },
  { id: 'borrows', label: tx('common:timesLent'), help: tx('assets:entriesInTheBorrowLog') },
] as const

/** Panel filters → asset API parameters. */
function toParams(f: FilterState): Record<string, string | undefined> {
  const bought = range(f.purchase_date), warranty = range(f.warranty_end_date)
  return {
    asset_type: csv(f.asset_type), brand: csv(f.brand), supplier: csv(f.supplier), location: csv(f.location),
    assignment_status: csv(f.assignment_status), condition_status: csv(f.condition_status), business_unit: csv(f.business_unit),
    employee_ids: csv(f.holder), warranty: csv(f.warranty), model: typeof f.model === 'string' ? f.model || undefined : undefined,
    purchase_from: bought.from, purchase_to: bought.to, warranty_from: warranty.from, warranty_to: warranty.to,
    cost_min: f.purchase_cost?.gte, cost_max: f.purchase_cost?.lte, open_repair: yesNo(f.open_repair),
    lifecycle: csv(f.lifecycle), write_off_reason: csv(f.write_off_reason), specs: specParams(f),
    ...Object.fromEntries(HISTORY.flatMap((h) => [[`${h.id}_min`, f[h.id]?.gte], [`${h.id}_max`, f[h.id]?.lte]])),
  }
}

/** Spec filters ("spec_cpu" etc.) → the API's specs JSON. */
function specParams(f: FilterState): string | undefined {
  const out: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(f)) if (k.startsWith('spec_') && choices(v).length) out[k.slice(5)] = choices(v)
  return Object.keys(out).length ? JSON.stringify(out) : undefined
}

const STAGES = [{ value: 'due', label: tx('assets:dueForReplacement') }, { value: 'soon', label: tx('assets:replaceWithin6Months') }, { value: 'in_service', label: tx('assets:inService') }, { value: 'unknown', label: tx('assets:noUsefulLifeSet') }]

const dash = <span className="text-gray-400">-</span>
/** Assigned and borrowed assets are with a person, not at a location. */
const withHolder = (a: Asset) => (a.assignment_status === 'Assigned' ? a.employee?.name ?? tx('assets:theHolder') : a.assignment_status === 'Borrowed' ? a.borrower_name ?? tx('assets:theBorrower') : null)
const COLUMNS: Column<Asset>[] = [
  { id: 'asset', label: tx('common:asset'), sort: 'brand', locked: true, render: (a) => <TitleCell title={[a.brand, a.model].filter(Boolean).join(' ') || a.asset_type} sub={a.serial_number ?? undefined} /> },
  { id: 'asset_type', label: tx('common:type'), sort: 'asset_type', render: (a) => a.other_type_name || a.asset_type },
  { id: 'holder', label: tx('common:holder'), sort: 'holder', render: (a) => a.employee
    ? <Link className="hover:text-primary hover:underline" to={`/employees/${a.employee.id}`} onClick={(e) => e.stopPropagation()}>{a.employee.name}</Link> : dash },
  { id: 'status', label: tx('common:status'), sort: 'assignment_status', render: (a) => (
    <div className="flex gap-1"><AssignmentBadge status={a.assignment_status} />{a.condition_status !== 'Operational' && <ConditionBadge status={a.condition_status} reason={a.write_off_reason} />}</div>) },
  { id: 'location', label: tx('common:location'), sort: 'location', render: (a) => withHolder(a) ? <span className="text-gray-500">{tx('assets:withWithHolder', { withHolder: withHolder(a) })}</span> : a.location || dash },
  { id: 'warranty', label: tx('common:warranty'), sort: 'warranty_end_date', render: (a) => {
    if (!a.warranty_end_date) return dash
    const left = daysUntil(a.warranty_end_date)
    return <span className={cn('tabular-nums', left !== null && left < 0 ? 'text-gray-400 line-through decoration-gray-300' : left !== null && left <= 90 ? 'font-medium text-amber-700' : 'text-gray-700')}>{formatDate(a.warranty_end_date)}</span>
  } },
  { id: 'brand', label: tx('assets:brand'), sort: 'brand', render: (a) => a.brand || dash },
  { id: 'model', label: tx('assets:model'), sort: 'model', render: (a) => a.model || dash },
  { id: 'serial', label: tx('assets:serialProductNo'), sort: 'serial_number', render: (a) => <span className="font-mono text-xs">{a.serial_number || '-'}</span> },
  { id: 'condition', label: tx('common:condition'), sort: 'condition_status', render: (a) => <ConditionBadge status={a.condition_status} /> },
  { id: 'business_unit', label: tx('common:businessUnit'), render: (a) => (a.employee?.business_units ?? []).join(', ') || dash },
  { id: 'supplier', label: tx('assets:supplier'), sort: 'supplier', render: (a) => a.supplier || dash },
  { id: 'purchase_date', label: tx('assets:purchased'), sort: 'purchase_date', render: (a) => <span className="tabular-nums">{formatDate(a.purchase_date)}</span> },
  { id: 'purchase_cost', label: tx('common:cost'), sort: 'purchase_cost', align: 'right', render: (a) => a.purchase_cost != null
    ? <>{Number(a.purchase_cost).toLocaleString(locale(), { maximumFractionDigits: 2 })}{a.currency && <span className="text-gray-400"> {a.currency}</span>}</> : dash },
  { id: 'created_at', label: tx('assets:added'), sort: 'created_at', render: (a) => <span className="tabular-nums">{formatDate(a.created_at)}</span> },
  { id: 'replacement_due', label: tx('assets:replacementDue'), sort: 'replacement_due', render: (a) => a.replacement_due
    ? <span className={cn('tabular-nums', lifecycleStage(a).tone)}>{formatDate(a.replacement_due)}</span> : dash },
  ...HISTORY.map((h): Column<Asset> => ({ id: h.id, label: h.label, sort: h.id, align: 'right', render: (a) => a.log_counts?.[h.id] || dash })),
  { id: 'write_off_reason', label: tx('assets:writeOffReason'), sort: 'write_off_reason', render: (a) => a.write_off_reason || (a.condition_status === 'Written-Off' ? <span className="text-gray-400">{tx('assets:noReason')}</span> : dash) },
  { id: 'written_off_on', label: tx('assets:writtenOffOn'), sort: 'written_off_on', render: (a) => a.written_off_on ? <span className="tabular-nums">{formatDate(a.written_off_on)}</span> : dash },
  { id: 'lifecycle', label: tx('assets:lifecycle'), render: (a) => <span className={lifecycleStage(a).tone}>{lifecycleStage(a).label}</span> },
  { id: 'book_value', label: tx('assets:bookValue'), align: 'right', render: (a) => {
    const v = bookValue(a)
    return v == null ? dash : <>{v.toLocaleString(locale(), { maximumFractionDigits: 2 })}{a.currency && <span className="text-gray-400"> {a.currency}</span>}</>
  } },
]
const SORTS: SortDef[] = [
  { id: 'created_at', label: tx('common:recentlyAdded'), kind: 'date' }, { id: 'brand', label: tx('assets:assetBrand') }, { id: 'asset_type', label: tx('common:type') },
  { id: 'holder', label: tx('common:holder') }, { id: 'assignment_status', label: tx('assets:assignment') }, { id: 'condition_status', label: tx('common:condition') },
  { id: 'location', label: tx('common:location') }, { id: 'supplier', label: tx('assets:supplier') }, { id: 'warranty_end_date', label: tx('assets:warrantyEnd'), kind: 'date' },
  { id: 'purchase_date', label: tx('assets:purchaseDate'), kind: 'date' }, { id: 'purchase_cost', label: tx('common:cost'), kind: 'number' }, { id: 'updated_at', label: tx('common:lastUpdated'), kind: 'date' },
  { id: 'replacement_due', label: tx('assets:replacementDue'), kind: 'date' }, { id: 'written_off_on', label: tx('assets:writtenOffOn'), kind: 'date' },
  ...HISTORY.map((h): SortDef => ({ id: h.id, label: h.label, kind: 'number' })),
]

export default function Assets() {
  const can = useCan()
  const navigate = useNavigate()
  const [sp] = useSearchParams()

  // Links from the dashboard (?type=, ?condition=, ?assignment=, ?sort=) open a matching view.
  const initial = useMemo((): TableSnapshot | undefined => {
    const type = sp.get('type') || sp.get('asset_type'), assignment = sp.get('assignment'), condition = sp.get('condition'), sort = sp.get('sort')
    if (!type && !assignment && !condition && !sort) return undefined
    const filters: FilterState = {}
    if (type) filters.asset_type = { in: type.split(',') }
    if (assignment) filters.assignment_status = { in: [assignment] }
    if (condition && condition !== 'In Repair') filters.condition_status = { in: [condition] }
    return { tab: condition === 'In Repair' ? 'in_repair' : 'all', filters, sort: sort ?? 'created_at', order: (sp.get('order') as 'asc' | 'desc') ?? 'desc' }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const t = useTableState({ key: 'assets', defaultSort: 'created_at', defaultOrder: 'desc', defaultColumns: ['asset_type', 'holder', 'status', 'location', 'warranty'], initial })
  const trash = !!t.extras.trash || sp.get('view') === 'trash'

  const [selected, setSelected] = useState<number[]>([])
  const [dialog, setDialog] = useState<null | 'add' | 'import' | 'bulk'>(null)
  const [assignId, setAssignId] = useState<number | null>(null)
  const [freeing, setFreeing] = useState<Asset | null>(null)
  const { confirm, dialog: confirmDialog } = useConfirm()

  const { data: ref } = useReference()
  const { data: employees = [] } = useEmployees(true)
  const { data: counts } = useAssetTabCounts()
  const core = useApi()
  const { data: usedSpecs = {} } = useQuery({ queryKey: ['asset-spec-values'], queryFn: () => core.assets.specValues(), staleTime: 5 * 60_000 })
  const specKeys = useMemo(() => [...new Set([...DEFAULT_SPEC_KEYS, ...Object.keys(usedSpecs)])], [usedSpecs])
  const fields = useMemo(() => {
    const names = (k: 'asset_type' | 'brand' | 'vendor' | 'location' | 'write_off_reason') => (ref?.[k] ?? []).map((r) => r.path)
    return [
      filterField('asset_type', tx('common:type'), 'select', names('asset_type')),
      filterField('brand', tx('assets:brand'), 'select', names('brand')),
      filterField('model', tx('assets:model'), 'text'),
      filterField('assignment_status', tx('assets:assignment'), 'select', shownOptions(ASSIGNMENT_STATUSES)),
      filterField('condition_status', tx('common:condition'), 'select', shownOptions(CONDITION_STATUSES)),
      ...HISTORY.map((h) => filterField(h.id, h.label, 'count', [], 0, h.help)),
      filterField('write_off_reason', tx('assets:writeOffReason'), 'select', [...names('write_off_reason'), { value: 'none', label: tx('assets:noReasonGiven') }]),
      filterField('holder', tx('common:holder'), 'select', employees.map((e) => ({ value: String(e.id), label: e.active ? e.name : tx('common:nameInactive', { name: e.name }) }))),
      filterField('business_unit', tx('common:businessUnit'), 'business_unit'),
      filterField('location', tx('common:location'), 'select', names('location'), 0, tx('assets:aPlaceAlsoFindsEverythingInside')),
      filterField('supplier', tx('assets:supplier'), 'select', names('vendor')),
      filterField('warranty', tx('common:warranty'), 'select', WARRANTY),
      filterField('warranty_end_date', tx('assets:warrantyEnds'), 'date'),
      filterField('purchase_date', tx('assets:purchased'), 'date'),
      filterField('purchase_cost', tx('assets:purchaseCost'), 'currency'),
      filterField('open_repair', tx('assets:hasAnOpenRepair'), 'boolean'),
      filterField('lifecycle', tx('assets:lifecycle'), 'select', STAGES),
      // One filter per specification field, from your spec lists and the values in use.
      ...specKeys.map((k) => filterField(`spec_${k}`, specLabel(k), 'select',
        [...new Set([...(((ref as unknown as Record<string, { name: string }[]>)?.[`spec:${k}`]) ?? []).map((i) => i.name), ...(usedSpecs[k] ?? [])])])),
    ]
  }, [ref, employees, usedSpecs, specKeys])

  const tab = TABS.find((x) => x.id === t.tab) ?? TABS[0]
  const panel = toParams(t.filters)
  const withWrittenOff = !!t.extras.writtenOff || tab.id === 'written_off' || !!panel.write_off_reason || (panel.condition_status ?? '').includes('Written-Off')
  const { data, isLoading, isFetching, error } = useAssets({
    ...panel, ...tab.params, q: t.search || undefined, deleted: trash || undefined, hide_written_off: !trash && !withWrittenOff ? true : undefined,
    page: t.page, page_size: t.pageSize, sort: t.sort, order: t.order,
  })
  const items = data?.items ?? []
  const assignAsset = items.find((i) => i.id === assignId)
  const remove = useAssetMutation((a, id: number) => a.assets.remove(id), dropFrom((id: number) => id, 'assets'))
  const restore = useAssetMutation((a, id: number) => a.assets.restore(id), dropFrom((id: number) => id, 'assets'))
  const [uploadFor, setUploadFor] = useState<Asset | null>(null)
  const [talkOn, setTalkOn] = useState<Asset | null>(null)
  const [writingOff, setWritingOff] = useState<Asset | 'selected' | null>(null)
  const filtered = !!t.search || Object.keys(t.filters).length > 0 || tab.id !== 'all'

  const rowMenu = (a: Asset): ReactNode => (
    <RowMenu items={trash ? [
      { label: tx('common:restore'), onSelect: () => restore.mutate(a.id, { onSuccess: () => toast.success(tx('assets:assetRestored')), onError: (e) => toast.error(errorMessage(e)) }), hidden: !can('asset.delete') },
    ] : [
      { label: tx('common:open'), onSelect: () => navigate(`/assets/${a.id}`) },
      { label: a.employee ? tx('common:reassign') : tx('common:assign'), icon: <UserPlus />, onSelect: () => setAssignId(a.id), hidden: !can('asset.edit') || a.assignment_status === 'Borrowed' || a.condition_status === 'Written-Off' },
      { label: tx('common:unassign'), icon: <UserMinus />, onSelect: () => setFreeing(a), hidden: !can('asset.edit') || !a.employee || a.assignment_status === 'Borrowed' },
      { label: tx('common:uploadDocuments'), icon: <FileUp />, onSelect: () => setUploadFor(a), hidden: !can('document.upload') },
      { label: tx('common:commentsTasks'), icon: <MessageSquare />, onSelect: () => setTalkOn(a) },
      { label: a.condition_status === 'Written-Off' ? tx('assets:writeOffReason') : tx('assets:writeOff'), icon: <Archive />, onSelect: () => setWritingOff(a), hidden: !can('asset.edit') },
      { label: tx('common:moveToTrash'), icon: <Trash2 />, danger: true, divider: true, hidden: !can('asset.delete'), onSelect: () => confirm(tx('assets:deleteAsset'), tx('assets:moveDisplayNameToTrashYou', { display_name: a.display_name }), () => remove.mutateAsync(a.id).then(() => toast.success(tx('common:movedToTrash'))), tx('common:delete')) },
    ]} />
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><Laptop className="h-5 w-5 text-gray-600" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{trash ? tx('assets:assetsInTrash') : tx('common:assets')}</h1>
            <p className="truncate text-sm text-gray-500">{trash ? tx('common:restoreAnythingDeletedByMistake') : tx('assets:everyDeviceWhoHoldsItAnd')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {trash && <Button variant="outline" size="sm" onClick={() => t.setExtra('trash', false)}>{tx('assets:backToAssets')}</Button>}
          {can('asset.create') && !trash && <Button variant="outline" size="sm" onClick={() => setDialog('import')}><Upload className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:import')}</span></Button>}
          {can('asset.create') && !trash && <Button size="sm" onClick={() => setDialog('add')}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('assets:addAsset')}</span></Button>}
        </div>
      </div>

      {!trash && <TableTabs tabs={TABS.map((x) => ({ id: x.id, label: x.label, count: counts?.[x.count], tone: x.tone }))} value={t.tab}
        onChange={(id) => { t.setTab(id); setSelected([]); if (id === 'warranty') t.setSort('warranty_end_date', 'asc') }} />}

      <TableToolbar state={t} searchPlaceholder={tx('assets:brandModelSerialHolder')} filterFields={fields} sorts={SORTS} columns={COLUMNS}
        more={<MoreMenu toggles={[
          { id: 'writtenOff', label: tx('assets:showWrittenOff'), value: !!t.extras.writtenOff, onChange: (v) => t.setExtra('writtenOff', v) },
          { id: 'trash', label: tx('common:showTrash'), value: trash, onChange: (v) => t.setExtra('trash', v) },
        ]} />} />

      <DataTable rows={items} rowKey={(a) => a.id} columns={COLUMNS} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading && !data} fetching={isFetching} error={error ? errorMessage(error) : null}
        onRowClick={(a) => navigate(`/assets/${a.id}`)} rowClassName={(a) => a.condition_status === 'Written-Off' && 'opacity-60'}
        selected={trash ? undefined : selected} onSelectedChange={trash || !can('asset.edit') ? undefined : (ids) => setSelected(ids as number[])}
        actions={rowMenu}
        empty={<EmptyRows icon={<Laptop className="h-9 w-9" />} title={trash ? tx('common:trashIsEmpty') : tx('assets:noAssetsMatch')}
          hint={!trash && !filtered && can('asset.create') ? tx('assets:addYourFirstAssetOrImport') : !trash ? tx('common:tryAnotherTabOrClearThe') : undefined} />}
        pager={{ page: t.page, pages: data?.total_pages ?? 1, total: data?.total ?? 0, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('assets:assets') }} />

      {selected.length > 0 && can('asset.edit') && !trash && (
        <div className="fixed bottom-20 left-1/2 z-[80] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 animate-sheet-up flex-wrap items-center gap-2 rounded-xl border bg-white/95 px-3 py-2 shadow-xl backdrop-blur lg:bottom-4">
          <span className="mr-1 text-sm font-semibold">{tx('common:countSelected', { count: selected.length })}</span>
          <Button size="sm" onClick={() => navigate(`/quick-actions?tab=assign&assets=${selected.join(',')}`)}><UserPlus className="h-3.5 w-3.5 sm:mr-1" /><span className="max-sm:sr-only">{tx('assets:assign')}</span></Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('bulk')}><Pencil className="h-3.5 w-3.5 sm:mr-1" /><span className="max-sm:sr-only">{tx('assets:bulkEdit')}</span></Button>
          <Button size="sm" variant="outline" onClick={() => setWritingOff('selected')}><Archive className="h-3.5 w-3.5 sm:mr-1" /><span className="max-sm:sr-only">{tx('assets:writeOff')}</span></Button>
          <Button variant="ghost" size="sm" className="text-gray-500" onClick={() => setSelected([])}>{tx('common:clear')}</Button>
        </div>
      )}

      {uploadFor && <UploadDialog link={{ entity_type: 'asset', entity_id: uploadFor.id }} linkLabel={uploadFor.display_name} onClose={() => setUploadFor(null)} />}
      {talkOn && <DiscussionDialog item={{ entity_type: 'asset', entity_id: talkOn.id, label: talkOn.display_name }} onClose={() => setTalkOn(null)} />}
      {dialog === 'add' && <AssetFormDialog onClose={() => setDialog(null)} onSaved={(a) => navigate(`/assets/${a.id}`)} />}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'bulk' && <BulkEditDialog ids={selected} onClose={() => { setDialog(null); setSelected([]) }} />}
      {writingOff && <WriteOffDialog ids={writingOff === 'selected' ? selected : [writingOff.id]} asset={writingOff === 'selected' ? undefined : writingOff}
        onClose={() => setWritingOff(null)} onDone={writingOff === 'selected' ? () => setSelected([]) : undefined} />}
      {assignAsset && <AssignDialog asset={assignAsset} onClose={() => setAssignId(null)} />}
      {freeing && <UnassignDialog asset={freeing} holder={freeing.employee?.name} onClose={() => setFreeing(null)} />}
      {confirmDialog}
    </div>
  )
}

const TEMPLATE = 'asset_type,brand,model,serial_number,location,purchase_date,purchase_cost,currency,supplier,warranty_end_date,cpu,ram,storage\nLaptop,Dell,Latitude 5440,ABC123,Head Office,2025-01-10,1200,USD,Dell Store,2028-01-10,i7,16GB,512GB\n'
const CORE_COLS = ['asset_type', 'type', 'other_type_name', 'brand', 'model', 'serial_number', 'serial', 'location', 'purchase_date', 'purchase_cost', 'cost', 'currency', 'supplier', 'vendor', 'warranty_end_date', 'warranty', 'notes']

function ImportDialog({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<AssetCreate[]>([])
  const [error, setError] = useState('')
  const defaultCurrency = useDefaultCurrency()
  const m = useAssetMutation((a, items: AssetCreate[]) => a.assets.import(items))
  const parse = async (file: File) => {
    setError('')
    const objs = csvToObjects(await file.text())
    const items = objs.map((o) => ({
      asset_type: o.asset_type || o.type, other_type_name: o.other_type_name || null, brand: o.brand || null, model: o.model || null,
      serial_number: o.serial_number || o.serial || null, location: o.location || null, purchase_date: o.purchase_date || null,
      purchase_cost: o.purchase_cost || o.cost || null, currency: o.currency || (o.purchase_cost || o.cost ? defaultCurrency : '') || null, supplier: o.supplier || o.vendor || null,
      warranty_end_date: o.warranty_end_date || o.warranty || null, notes: o.notes || null,
      specs: Object.fromEntries(Object.entries(o).filter(([k, v]) => !CORE_COLS.includes(k) && v)),
    })).filter((r) => r.asset_type)
    if (!items.length) setError(tx('assets:noRowsWithAnAssetType'))
    setRows(items as AssetCreate[])
  }
  const sample = useMemo(() => URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' })), [])
  return (
    <Modal size="lg" title={tx('assets:importAssetsFromCSV')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!rows.length || m.isPending} loading={m.isPending} onClick={() => m.mutate(rows, {
        onSuccess: (r) => { toast.success(r.skipped ? tx('assets:importedCreatedAssetSSkippedSkipped', { created: r.created, skipped: r.skipped }) : tx('assets:importedCreatedAssetS', { created: r.created })); onClose() },
        onError: (e) => toast.error(errorMessage(e)),
      })}>{m.isPending ? tx('common:importing') : tx('assets:importCount', { count: rows.length || '' })}</Button>
    </>}>
      <div className="space-y-3 text-sm">
        <p className="text-gray-600"><Rich k="assets:oneAssetPerRowRequiredColumn" c={{ code: <code /> }} /></p>
        <a href={sample} download="assets-template.csv" className="inline-flex items-center gap-1 text-primary hover:underline"><Download className="h-4 w-4" />{tx('assets:downloadTemplate')}</a>
        <Field label={tx('assets:csvFile')}><input type="file" className="block w-full min-w-0 text-sm" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && parse(e.target.files[0])} /></Field>
        {error && <p className="text-red-600">{error}</p>}
        {rows.length > 0 && (
          <div className="max-h-56 overflow-auto rounded border">
            <table className="w-full text-xs"><thead className="sticky top-0 bg-gray-50"><tr>{[tx('common:type'), tx('assets:brand'), tx('assets:model'), tx('assets:serial'), tx('assets:specs')].map((h) => <th key={h} className="px-2 py-1 text-left">{h}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 50).map((r, i) => <tr key={i} className="border-t"><td className="px-2 py-1">{r.asset_type}</td><td className="px-2 py-1">{r.brand}</td><td className="px-2 py-1">{r.model}</td><td className="px-2 py-1">{r.serial_number}</td><td className="px-2 py-1 text-gray-500">{Object.keys(r.specs ?? {}).join(', ')}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}

function BulkEditDialog({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const { data: ref } = useReference()
  const [f, setF] = useState({ location: '', condition_status: '', write_off_reason: '', supplier: '' })
  const needsReason = f.condition_status === 'Written-Off' && !f.write_off_reason
  const m = useAssetMutation((a, _: void) => a.assets.bulkUpdate({ ids, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }))
  return (
    <Modal title={tx('assets:editCountAssetS', { count: ids.length })} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!Object.values(f).some(Boolean) || needsReason || m.isPending} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => { toast.success(tx('assets:assetsUpdated')); onClose() }, onError: (e) => toast.error(errorMessage(e)) })}>{tx('assets:apply')}</Button>
    </>}>
      <div className="space-y-3">
        <p className="text-sm text-gray-500">{tx('assets:onlyTheFieldsYouFillIn')}</p>
        <Field label={tx('common:location')}><Select value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })}><option value="">{tx('assets:keep')}</option>{(ref?.location ?? []).map((l) => <option key={l.id}>{l.path}</option>)}</Select></Field>
        <Field label={tx('common:condition')}><Select value={f.condition_status} onChange={(e) => setF({ ...f, condition_status: e.target.value, write_off_reason: '' })}><option value="">{tx('assets:keep')}</option>{CONDITION_STATUSES.map((c) => <option key={c} value={c}>{shown(c)}</option>)}</Select></Field>
        {f.condition_status === 'Written-Off' && <div className="space-y-1.5"><p className="text-xs font-medium text-gray-600">{tx('assets:whatHappened')}<span className="text-red-500"> *</span></p>
          <ReasonPicker value={f.write_off_reason || null} onChange={(v) => setF({ ...f, write_off_reason: v ?? '' })} /></div>}
        <Field label={tx('assets:supplier')}><Select value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })}><option value="">{tx('assets:keep')}</option>{(ref?.vendor ?? []).map((l) => <option key={l.id}>{l.name}</option>)}</Select></Field>
      </div>
    </Modal>
  )
}
