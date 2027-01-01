import { tx, shownOptions, said } from '@/i18n'
import Rich from '@/i18n/Rich'
import { useSessionState } from '@/lib/session-state'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { Users, UserPlus, UserMinus, UserRound, Upload, X, Pencil, Building2, Trash2, Check, CircleDot, Download, FileSpreadsheet, FileUp, MessageSquare, Network, Plus, Search } from 'lucide-react'
import { dropFrom, errorMessage, formatDate, GENDERS, optimistic, patchRows, useEmployeeStats, useReference, type EmployeeStats } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Select } from '@/components/ui/select'
import { COUNTRIES } from '@/lib/countries'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import { useAuthStore } from '../store/auth'
import { UploadDialog } from '@/components/documents/DocumentDialogs'
import { DiscussionDialog } from '@/components/collab/Discussion'
import { cn } from '@/lib/utils'
import type { Employee } from '../types'
import SharedAccountsTable from '../components/SharedAccounts'
import OffboardDialog from '../components/OffboardDialog'
import EmployeeFormDialog from '../components/EmployeeFormDialog'
import { useConfirm } from '@/components/assets/shared'
import { Switch } from '@/components/DynamicTable'
import {
  DataTable, EmptyRows, TableTabs, TableToolbar, TitleCell, choices, clientRows, filterField, useTableState,
  type Column, type SortDef,
} from '@/components/data-table'

interface BusinessUnit { id: number; name: string; active: boolean }
interface Department { id: number; name: string; employee_count: number }

interface ImportPreview {
  columns: string[]
  mapping: { [field: string]: string | null }
  total_rows: number
  preview_rows: { name: string; business_units: string[]; email: string | null; title: string | null; department?: string | null; country?: string | null }[]
}

interface ImportResult { created: number; updated: number; skipped: number; errors: string[]; total_rows: number }

export type EmployeesSection = 'employees' | 'units' | 'departments' | 'shared'

const apiMsg = (err: any, fallback: string) => err?.response?.data?.error?.message || err?.response?.data?.detail || fallback
const dash = <span className="text-gray-400">-</span>

function useEmployeesAll() {
  return useQuery<Employee[]>({
    queryKey: ['employees', { include_inactive: true }],
    queryFn: async () => (await api.get('/employees?include_inactive=true')).data,
    retry: 1,
  })
}
function useBusinessUnitsAll() {
  return useQuery<BusinessUnit[]>({ queryKey: ['business-units', 'all'], queryFn: async () => (await api.get('/business-units?include_inactive=true')).data, retry: 1 })
}
function useDepartments() {
  return useQuery<Department[]>({ queryKey: ['departments'], queryFn: async () => (await api.get('/departments')).data, retry: 1 })
}
function useInvalidate() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['employees'] })
    qc.invalidateQueries({ queryKey: ['business-units'] })
    qc.invalidateQueries({ queryKey: ['departments'] })
  }
}

/** Employees directory, shared accounts, business units and departments (one section at a time). */
export default function EmployeesPanel({ show = 'employees' }: { show?: EmployeesSection }) {
  if (show === 'shared') return <SharedAccountsTable />
  if (show === 'units') return <BusinessUnitsTable />
  if (show === 'departments') return <DepartmentsTable />
  return <EmployeeDirectory />
}

/* ---------------------------------------------------------------- directory */

type Tab = 'active' | 'resigned' | 'all'
const TABS: { id: Tab; label: string }[] = [{ id: 'active', label: tx('people:active') }, { id: 'resigned', label: tx('people:resigned') }, { id: 'all', label: tx('common:all') }]

/** An employee with what they hold and have held. */
type Row = Employee & { stats?: EmployeeStats }
const total = (e: Row) => Object.values(e.stats?.assignments ?? {}).reduce((n, x) => n + x, 0)
/** Most assignments of one asset type, looking only at `types` when given. */
const mostOfOne = (e: Row, types: string[] = []) => Math.max(0, ...Object.entries(e.stats?.assignments ?? {}).filter(([t]) => !types.length || types.includes(t)).map(([, n]) => n))

const COLUMNS: Column<Row>[] = [
  { id: 'name', label: tx('common:name'), sort: 'name', locked: true, render: (e) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{e.name.charAt(0).toUpperCase()}</span>
      <TitleCell title={<Link to={`/employees/${e.id}`} className="hover:underline" onClick={(ev) => ev.stopPropagation()}>{e.name}</Link>} />
    </div>
  ) },
  { id: 'title', label: tx('people:title'), sort: 'title', render: (e) => e.title || dash },
  { id: 'department', label: tx('people:department'), sort: 'department', render: (e) => e.department || dash },
  { id: 'business_units', label: tx('people:businessUnits'), render: (e) => (e.business_units || []).length ? (
    <div className="flex gap-1">{e.business_units.map((u) => <span key={u} className="inline-flex items-center whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">{u}</span>)}</div>
  ) : dash },
  { id: 'country', label: tx('people:country'), sort: 'country', render: (e) => e.country || dash },
  { id: 'email', label: tx('people:email'), sort: 'email', render: (e) => e.email
    ? <a href={`mailto:${e.email}`} className="hover:text-primary hover:underline" onClick={(ev) => ev.stopPropagation()}>{e.email}</a> : dash },
  { id: 'phone', label: tx('people:phone'), render: (e) => e.phone
    ? <a href={`tel:${e.phone}`} className="hover:text-primary hover:underline" onClick={(ev) => ev.stopPropagation()}>{e.phone}</a> : dash },
  { id: 'region', label: tx('people:region'), sort: 'regions', render: (e) => (e.regions ?? []).join(', ') || dash },
  { id: 'assets', label: tx('people:assetsNow'), sort: 'assets', align: 'right', render: (e) => e.stats?.assets || dash },
  { id: 'seats', label: tx('people:licenseSeats'), sort: 'seats', align: 'right', render: (e) => e.stats?.seats || dash },
  { id: 'assignments', label: tx('people:assetsEverAssigned'), sort: 'assignments', align: 'right', render: (e) => total(e) || dash },
  { id: 'same_type', label: tx('people:assignedByType'), sort: 'same_type', render: (e) => Object.entries(e.stats?.assignments ?? {}).sort((a, b) => b[1] - a[1])
    .map(([type, n]) => (n > 1 ? `${type} ×${n}` : type)).join(', ') || dash },
  { id: 'gender', label: tx('people:gender'), sort: 'gender', render: (e) => e.gender || dash },
  { id: 'joined', label: tx('people:joined'), sort: 'join_date', render: (e) => e.join_date ? <span className="tabular-nums">{formatDate(e.join_date)}</span> : dash },
  { id: 'resigned', label: tx('people:resigned'), sort: 'resignation_date', render: (e) => e.resignation_date ? <span className="tabular-nums">{formatDate(e.resignation_date)}</span> : dash },
  { id: 'status', label: tx('common:status'), sort: 'status', render: (e) => <Badge variant={e.active ? 'success' : 'secondary'}>{e.active ? tx('people:active') : tx('people:resigned')}</Badge> },
]
const SORTS: SortDef[] = [
  { id: 'name', label: tx('common:name') }, { id: 'title', label: tx('people:title') }, { id: 'department', label: tx('people:department') }, { id: 'country', label: tx('people:country') },
  { id: 'join_date', label: tx('people:joined'), kind: 'date' }, { id: 'resignation_date', label: tx('people:resigned'), kind: 'date' }, { id: 'created_at', label: tx('common:recentlyAdded'), kind: 'date' },
  { id: 'assets', label: tx('people:assetsNow'), kind: 'number' }, { id: 'seats', label: tx('people:licenseSeats'), kind: 'number' },
  { id: 'assignments', label: tx('people:assetsEverAssigned'), kind: 'number' }, { id: 'same_type', label: tx('people:mostOfOneAssetType'), kind: 'number' },
]

/** Value of one employee for filtering and sorting in the browser. */
function employeeValue(e: Row, slug: string, types: string[] = []): unknown {
  switch (slug) {
    // A region also finds the people in the places inside it.
    case 'region': return (e.regions ?? []).flatMap((r) => r.split(' > ').map((_, i, all) => all.slice(0, i + 1).join(' > ')))
    case 'assets': return e.stats?.assets ?? 0
    case 'seats': return e.stats?.seats ?? 0
    case 'assignments': return total(e)
    case 'same_type': return mostOfOne(e, types)
    case 'had_type': return Object.keys(e.stats?.assignments ?? {})
    case 'business_unit': return e.business_units
    case 'status': return e.active ? 'Active' : 'Resigned'
    default: return (e as unknown as Record<string, unknown>)[slug] ?? null
  }
}
const employeeText = (e: Employee) => [e.name, e.email, e.phone, e.title, e.department, e.country, ...(e.regions || []), ...(e.business_units || [])].filter(Boolean).join(' ')
const distinct = (rows: Employee[], pick: (e: Employee) => string | null | undefined) =>
  [...new Set(rows.map(pick).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b))

function EmployeeDirectory() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const canManage = useAuthStore((st) => st.hasPermission('employee.manage'))
  const canRelease = useAuthStore((st) => st.hasPermission('record.edit'))
  const t = useTableState({ key: 'employees', defaultSort: 'name', defaultTab: 'active', defaultColumns: ['department', 'business_units', 'country', 'email', 'joined', 'status'] })
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [editing, setEditing] = useState<Employee | 'new' | null>(null)
  const [offboarding, setOffboarding] = useState<Employee | null>(null)
  const [showImport, setShowImport] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [bulkBu, setBulkBu] = useState('')
  const [uploadFor, setUploadFor] = useState<Employee | null>(null)
  const [talkOn, setTalkOn] = useState<Employee | null>(null)
  const canUpload = useAuthStore((st) => st.hasPermission('document.upload'))
  const [bulkDept, setBulkDept] = useState('')
  const [bulkCountry, setBulkCountry] = useState('')

  const { data: employees, isLoading, isFetching, error } = useEmployeesAll()
  const { data: businessUnits = [] } = useBusinessUnitsAll()
  const { data: departments = [] } = useDepartments()
  const seesAssets = useAuthStore((st) => st.hasPermission('asset.view'))
  const seesRecords = useAuthStore((st) => st.hasPermission('record.view'))
  const { data: stats } = useEmployeeStats()
  const { data: ref } = useReference()
  const all = useMemo((): Row[] => (employees ?? []).map((e) => ({ ...e, stats: stats?.[e.id] })), [employees, stats])
  const columns = useMemo(() => COLUMNS.filter((c) => (['assets', 'assignments', 'same_type'].includes(c.id) ? seesAssets : c.id === 'seats' ? seesRecords : true)), [seesAssets, seesRecords])
  const sorts = useMemo(() => SORTS.filter((c) => (['assets', 'assignments', 'same_type'].includes(c.id) ? seesAssets : c.id === 'seats' ? seesRecords : true)), [seesAssets, seesRecords])

  // Countries already in use come first, then all others.
  const bulkCountries = useMemo(() => [...new Set([...distinct(all, (e) => e.country), ...COUNTRIES])], [all])

  const fields = useMemo(() => [
    filterField('department', tx('people:department'), 'select', [...new Set([...departments.map((d) => d.name), ...distinct(all, (e) => e.department)])]),
    filterField('business_unit', tx('common:businessUnit'), 'business_unit'),
    filterField('country', tx('people:country'), 'select', distinct(all, (e) => e.country)),
    filterField('region', tx('people:region'), 'select', [...new Set([...(ref?.region ?? []).map((r) => r.path), ...all.flatMap((e) => e.regions ?? [])])], 0, tx('people:aRegionAlsoFindsEverythingInside')),
    ...(seesAssets ? [
      filterField('same_type', tx('people:timesAssignedTheSameAssetType'), 'count', [], 0, tx('people:forExample2OrMoreFinds')),
      filterField('had_type', tx('people:assetTypesTheyHad'), 'select', [...new Set(all.flatMap((e) => Object.keys(e.stats?.assignments ?? {})))].sort()),
      filterField('assignments', tx('people:assetsEverAssigned'), 'count', [], 0, tx('people:everyAssignmentInTheirHistoryCurrent')),
      filterField('assets', tx('people:assetsTheyHaveNow'), 'count'),
    ] : []),
    ...(seesRecords ? [filterField('seats', tx('people:licenseSeats'), 'count', [], 0, tx('people:licensesTheyHoldNow'))] : []),
    filterField('title', tx('people:title'), 'select', distinct(all, (e) => e.title)),
    filterField('gender', tx('people:gender'), 'select', shownOptions(GENDERS)),
    filterField('join_date', tx('people:joined'), 'date'),
    filterField('resignation_date', tx('people:resigned'), 'date'),
    filterField('status', tx('common:status'), 'select', [{ value: 'Active', label: tx('people:active') }, { value: 'Resigned', label: tx('people:resigned') }]),
  ], [all, departments, ref, seesAssets, seesRecords])

  const counts = useMemo(() => ({ active: all.filter((e) => e.active).length, resigned: all.filter((e) => !e.active).length, all: all.length }), [all])
  const inTab = useMemo(() => all.filter((e) => (t.tab === 'active' ? e.active : t.tab === 'resigned' ? !e.active : true)), [all, t.tab])
  const view = clientRows(inTab, t, fields, (e, slug) => employeeValue(e, slug, choices(t.filters.had_type)), employeeText)
  const filtered = !!t.search || Object.keys(t.filters).length > 0

  const remove = useMutation({ mutationFn: async (id: number) => api.delete(`/employees/${id}`), ...optimistic<number>(qc, dropFrom((id) => id, 'employees')), onSuccess: invalidate })
  const bulkDelete = useMutation({ mutationFn: async (ids: number[]) => (await api.delete('/employees/bulk', { data: { ids } })).data as { deleted: number }, ...optimistic<number[]>(qc, dropFrom((ids) => ids, 'employees')) })
  const bulkUpdate = useMutation({
    mutationFn: async (arg: { ids: number[]; business_units?: string[]; department?: string; country?: string; active?: boolean }) => (await api.post('/employees/bulk', arg)).data as { updated: number },
    ...optimistic<{ ids: number[]; business_units?: string[]; department?: string; active?: boolean }>(qc,
      [{ key: ['employees'], update: (old, { ids, ...change }) => patchRows(old, ids, (e) => ({ ...e, ...change })) }], (err) => toast.error(apiMsg(err, tx('people:bulkUpdateFailed')))),
    onSuccess: (d) => { invalidate(); setSelected([]); setBulkBu(''); setBulkDept(''); setBulkCountry(''); toast.success(tx('people:updatedPlural', { plural: tx('people:countEmployees', { count: d.updated }) })) },
  })

  const rowMenu = (e: Employee): ReactNode => (
    <RowMenu label={tx('people:actionsForName', { name: e.name })} items={[
      { label: tx('people:openProfile'), icon: <UserRound />, onSelect: () => navigate(`/employees/${e.id}`) },
      { label: tx('common:edit'), icon: <Pencil />, onSelect: () => setEditing(e), hidden: !canManage },
      { label: tx('common:uploadDocuments'), icon: <FileUp />, onSelect: () => setUploadFor(e), hidden: !canUpload },
      { label: tx('common:commentsTasks'), icon: <MessageSquare />, onSelect: () => setTalkOn(e) },
      { label: tx('people:releaseSeats'), icon: <UserMinus />, onSelect: () => setOffboarding(e), hidden: !canRelease },
      { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, hidden: !canManage, onSelect: () =>
        confirm(tx('people:deleteEmployee'), tx('people:deleteNameAssignmentHistoryKeepsThe', { name: e.name }), () => remove.mutateAsync(e.id).then(() => toast.success(tx('people:nameDeleted', { name: e.name }))), tx('common:delete')) },
    ]} />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <TableTabs tabs={TABS.map((x) => ({ id: x.id, label: x.label, count: employees ? counts[x.id] : null }))} value={t.tab}
        onChange={(id) => { t.setTab(id); setSelected([]) }} />

      <TableToolbar state={t} searchPlaceholder={tx('people:nameEmailDepartmentCountry')} filterFields={fields} sorts={sorts} columns={columns}
        actions={canManage && <>
          <Button variant="outline" size="sm" onClick={() => setShowImport(true)}><Upload className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:import')}</span></Button>
          <Button size="sm" onClick={() => setEditing('new')}><UserPlus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('people:addEmployee')}</span></Button>
        </>} />

      <DataTable rows={view.rows} rowKey={(e) => e.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading} fetching={isFetching && !isLoading} error={error ? errorMessage(error) : null}
        onRowClick={(e) => navigate(`/employees/${e.id}`)} rowClassName={(e) => !e.active && 'opacity-70'}
        selected={canManage ? selected : undefined} onSelectedChange={canManage ? (ids) => setSelected(ids as number[]) : undefined}
        actions={rowMenu}
        empty={<EmptyRows icon={<Users className="h-9 w-9" />} title={all.length === 0 ? tx('people:noEmployeesYet') : tx('people:noEmployeesMatch')}
          hint={all.length === 0 && canManage ? tx('people:useImportCSVXLSXForYour') : filtered || t.tab !== 'all' ? tx('common:tryAnotherTabOrClearThe') : undefined} />}
        pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('people:employees') }} />

      {uploadFor && <UploadDialog link={{ entity_type: 'employee', entity_id: uploadFor.id }} linkLabel={uploadFor.name} onClose={() => setUploadFor(null)} />}
      {talkOn && <DiscussionDialog item={{ entity_type: 'employee', entity_id: talkOn.id, label: talkOn.name }} onClose={() => setTalkOn(null)} />}

      {/* Bulk actions: floating bar while rows are selected */}
      {selected.length > 0 && canManage && (
        <div className="fixed bottom-20 left-1/2 z-[80] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 animate-sheet-up flex-wrap items-center gap-2 rounded-xl border bg-white/95 px-3 py-2 shadow-xl backdrop-blur lg:bottom-4">
          <span className="mr-1 text-sm font-semibold max-sm:basis-full">{tx('common:countSelected', { count: selected.length })}</span>
          <div className="flex items-center gap-1 max-sm:basis-full">
            <Select className="h-8 max-w-[150px] text-xs max-sm:max-w-none max-sm:flex-1" value={bulkBu} onChange={(e) => setBulkBu(e.target.value)} aria-label={tx('people:businessUnitToSet')}>
              <option value="">{tx('people:businessUnit')}</option>
              {businessUnits.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
            </Select>
            <Button size="sm" variant="outline" disabled={!bulkBu || bulkUpdate.isPending} loading={bulkUpdate.isPending} onClick={() => bulkUpdate.mutate({ ids: selected, business_units: [bulkBu] })}>{tx('people:set')}</Button>
          </div>
          <div className="flex items-center gap-1 max-sm:basis-full">
            <Select className="h-8 max-w-[150px] text-xs max-sm:max-w-none max-sm:flex-1" value={bulkDept} onChange={(e) => setBulkDept(e.target.value)} aria-label={tx('people:departmentToSet')}>
              <option value="">{tx('people:department2')}</option>
              {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
            </Select>
            <Button size="sm" variant="outline" disabled={!bulkDept || bulkUpdate.isPending} loading={bulkUpdate.isPending} onClick={() => bulkUpdate.mutate({ ids: selected, department: bulkDept })}>{tx('people:set')}</Button>
          </div>
          <div className="flex items-center gap-1 max-sm:basis-full">
            <Select className="h-8 max-w-[150px] text-xs max-sm:max-w-none max-sm:flex-1" value={bulkCountry} onChange={(e) => setBulkCountry(e.target.value)} aria-label={tx('people:countryToSet')}>
              <option value="">{tx('people:country2')}</option>
              {bulkCountries.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            <Button size="sm" variant="outline" disabled={!bulkCountry || bulkUpdate.isPending} loading={bulkUpdate.isPending} onClick={() => bulkUpdate.mutate({ ids: selected, country: bulkCountry })}>{tx('people:set')}</Button>
          </div>
          <Button size="sm" variant="outline" loading={bulkUpdate.isPending} onClick={() => bulkUpdate.mutate({ ids: selected, active: true })}>{tx('people:activate')}</Button>
          <Button size="sm" variant="outline" loading={bulkUpdate.isPending} onClick={() => bulkUpdate.mutate({ ids: selected, active: false })}>{tx('people:deactivate')}</Button>
          <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50" disabled={bulkDelete.isPending}
            onClick={() => confirm(tx('people:deleteEmployees'), tx('people:deletePluralExistingAssignmentHistoryKeeps', { plural: tx('people:countSelectedEmployees', { count: selected.length }) }),
              () => bulkDelete.mutateAsync(selected).then((d) => { invalidate(); setSelected([]); toast.success(tx('people:deletedPlural', { plural: tx('people:countEmployees', { count: d.deleted }) })) }), tx('common:delete'))}>
            <Trash2 className="h-3.5 w-3.5 sm:mr-1" /><span className="max-sm:sr-only">{tx('common:delete')}</span>
          </Button>
          <Button variant="ghost" size="sm" className="text-gray-500" onClick={() => setSelected([])}>{tx('common:clear')}</Button>
        </div>
      )}

      {editing && <EmployeeFormDialog employee={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={invalidate} />}
      {showImport && <ImportEmployeesDialog onClose={() => setShowImport(false)} onImported={invalidate} />}
      {offboarding && <OffboardDialog employee={offboarding} onClose={() => setOffboarding(null)} />}
      {confirmDialog}
    </div>
  )
}

/* ------------------------------------------------- business units / departments */

interface MasterRow { id: number; name: string; active: boolean; employees: number }

/** Simple master list (business units, departments): add, rename inline, switch on/off, delete. */
function MasterListTable({ listKey, noun, icon, rows, loading, error, withActive, onSave, onDelete, deleteNote }: {
  listKey: string
  noun: string
  icon: ReactNode
  rows: MasterRow[]
  loading: boolean
  error: unknown
  withActive?: boolean
  onSave: (id: number | null, payload: Record<string, unknown>) => Promise<unknown>
  onDelete: (id: number) => Promise<unknown>
  deleteNote: string
}) {
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [adding, setAdding] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [search, setSearch] = useSessionState(`${listKey}-search`, '')
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const lower = noun.toLowerCase()
  const shown = rows.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase())).sort((x, y) => x.name.localeCompare(y.name))

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try { await fn(); toast.success(ok); return true } catch (e) { toast.error(apiMsg(e, tx('people:couldNotSaveTheLower', { lower }))); return false } finally { setBusy(false) }
  }
  const add = async () => { const name = adding.trim(); if (name && await run(() => onSave(null, { name }), tx('people:nounNameAdded', { noun, name }))) setAdding('') }
  const rename = async () => {
    if (!editing) return
    const name = editing.name.trim()
    const before = rows.find((r) => r.id === editing.id)?.name
    if (!name || name === before) { setEditing(null); return }
    if (await run(() => onSave(editing.id, { name }), tx('people:nounRenamed', { noun }))) setEditing(null)
  }

  const columns: Column<MasterRow>[] = [
    { id: 'name', label: tx('common:name'), locked: true, render: (r) => editing?.id === r.id ? (
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void rename() }} onClick={(e) => e.stopPropagation()}>
        <Input autoFocus className="h-8 max-w-xs" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          onBlur={() => void rename()} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null) }} aria-label={tx('people:renameName', { name: r.name })} />
      </form>
    ) : <span className="font-medium text-gray-900">{r.name}</span> },
    { id: 'employees', label: tx('common:employees'), align: 'right', render: (r) => r.employees },
    ...(withActive ? [{ id: 'active', label: tx('common:active'), align: 'right' as const, render: (r: MasterRow) => (
      <Switch checked={r.active} label={tx('people:nameActive', { name: r.name })} onChange={(v) => void run(() => onSave(r.id, { active: v }), v ? tx('people:nameActivated', { name: r.name }) : tx('people:nameDeactivated', { name: r.name }))} />
    ) }] : []),
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input className="h-9 pl-9" placeholder={tx('people:searchLowerS', { lower })} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={tx('people:searchLowerS2', { lower })} />
        </div>
        <span className="text-sm text-gray-500">{rows.length} {rows.length === 1 ? lower : `${lower}s`}</span>
        {!showAdd && <Button size="sm" className="ml-auto" onClick={() => setShowAdd(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" />{tx('people:addLower', { lower })}</Button>}
      </div>
      {showAdd && (
        <form className="flex animate-pop-in items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/40 p-2" onSubmit={(e) => { e.preventDefault(); void add() }}>
          <Input autoFocus className="h-9 flex-1 bg-white" placeholder={tx('people:newLowerName', { lower })} value={adding} onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setShowAdd(false); setAdding('') } }} aria-label={tx('people:newLowerName', { lower })} />
          <Button type="submit" size="sm" disabled={!adding.trim() || busy}>{tx('common:add')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setShowAdd(false); setAdding('') }}>{tx('common:cancel')}</Button>
        </form>
      )}
      <DataTable rows={shown} rowKey={(r) => r.id} columns={columns} loading={loading} error={error ? errorMessage(error) : null} dense
        rowClassName={(r) => !r.active && 'opacity-60'}
        actions={(r) => (
          <div className="flex justify-end gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
            <button className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label={tx('people:renameName', { name: r.name })} title={tx('people:rename')} onClick={() => setEditing({ id: r.id, name: r.name })}><Pencil className="h-3.5 w-3.5" /></button>
            <button className="rounded-md p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600" aria-label={tx('people:deleteName', { name: r.name })} title={tx('common:delete')}
              onClick={() => confirm(tx('people:deleteLower', { lower }), <><Rich k="people:deleteNameDeleteNote" v={{ name: r.name, deleteNote }} c={{ b: <b /> }} /></>, () => onDelete(r.id).then(() => toast.success(tx('people:nameDeleted', { name: r.name }))), tx('common:delete'))}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        )}
        empty={<EmptyRows icon={icon} title={rows.length ? tx('people:noLowerSMatch', { lower }) : tx('people:noLowerSYet', { lower })} hint={rows.length ? tx('people:clearTheSearch') : tx('people:useAddLowerToCreateThe', { lower })} />} />
      {confirmDialog}
    </div>
  )
}

function BusinessUnitsTable() {
  const invalidate = useInvalidate()
  const { data: units = [], isLoading, error } = useBusinessUnitsAll()
  const { data: employees = [] } = useEmployeesAll()
  const rows = useMemo(() => units.map((u) => ({ id: u.id, name: u.name, active: u.active, employees: employees.filter((e) => (e.business_units || []).includes(u.name)).length })), [units, employees])
  return (
    <MasterListTable listKey="business-units" noun={tx('common:businessUnit')} icon={<Building2 className="h-9 w-9" />} rows={rows} loading={isLoading} error={error} withActive
      onSave={async (id, payload) => { await (id ? api.put(`/business-units/${id}`, payload) : api.post('/business-units', payload)); invalidate() }}
      onDelete={async (id) => { await api.delete(`/business-units/${id}`); invalidate() }}
      deleteNote={tx('people:valuesKeepTheName')} />
  )
}

function DepartmentsTable() {
  const invalidate = useInvalidate()
  const { data: departments = [], isLoading, error } = useDepartments()
  const rows = useMemo(() => departments.map((d) => ({ id: d.id, name: d.name, active: true, employees: d.employee_count })), [departments])
  return (
    <MasterListTable listKey="departments" noun={tx('people:department')} icon={<Network className="h-9 w-9" />} rows={rows} loading={isLoading} error={error}
      onSave={async (id, payload) => { await (id ? api.put(`/departments/${id}`, payload) : api.post('/departments', payload)); invalidate() }}
      onDelete={async (id) => { await api.delete(`/departments/${id}`); invalidate() }}
      deleteNote={tx('people:employeesKeepTheDepartment')} />
  )
}

/* ------------------------------------------------------------------- import */

const IMPORT_FIELDS = ['name', 'business_units', 'department', 'country', 'email', 'title', 'phone', 'join_date'] as const
const IMPORT_LABEL: Record<(typeof IMPORT_FIELDS)[number], string> = {
  name: 'Name', business_units: tx('common:businessUnit'), department: tx('people:department'), country: tx('people:country'), email: tx('people:email'), title: tx('people:title'), phone: tx('people:phone'), join_date: tx('people:joinDate'),
}
const TEMPLATE_HREF = 'data:text/csv;charset=utf-8,' + encodeURIComponent('Name,Business Unit,Department,Country,Email,Title\nExample Person,Javelin,Finance,Myanmar,example@example.com,Manager\n')

/** CSV / XLSX upload (click or drag and drop) with column matching. */
function ImportEmployeesDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [importMap, setImportMap] = useState<Record<string, string | null>>({})
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState('')
  const [dragOver, setDragOver] = useState(false)

  const previewMutation = useMutation({
    mutationFn: async (arg: { file: File; mapping?: Record<string, string | null> }) => {
      const fd = new FormData()
      fd.append('file', arg.file)
      if (arg.mapping) fd.append('mapping', JSON.stringify(arg.mapping))
      return api.post('/employees/import-file?preview=true', fd)
    },
    onSuccess: (res) => { setImportPreview(res.data); setImportMap(res.data.mapping || {}); setImportError('') },
    onError: (err: any) => setImportError(apiMsg(err, tx('people:couldNotReadThatFile'))),
  })
  const importRun = useMutation({
    mutationFn: async () => {
      if (!importFile) throw new Error('no file')
      const fd = new FormData()
      fd.append('file', importFile)
      fd.append('mapping', JSON.stringify(importMap))
      return api.post('/employees/import-file', fd)
    },
    onSuccess: (res) => {
      onImported()
      const d = res.data as { created: number; updated: number; skipped: number; errors: string[]; total_rows?: number }
      setImportResult({ created: d.created, updated: d.updated, skipped: d.skipped, errors: d.errors || [], total_rows: d.total_rows ?? 0 })
      setImportError('')
    },
    onError: (err: any) => setImportError(apiMsg(err, tx('common:importFailed'))),
  })
  const pickFile = (f: File | null) => {
    setImportFile(f); setImportPreview(null); setImportResult(null); setImportError('')
    if (f) previewMutation.mutate({ file: f })
  }

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <Card className="max-h-[92vh] w-full max-w-lg overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{tx('people:importEmployees')}</CardTitle>
            <button onClick={onClose} className="rounded p-1 text-gray-400 hover:bg-gray-100" aria-label={tx('common:close2')}><X className="h-4 w-4" /></button>
          </div>
          <ol className="mt-3 flex items-center gap-1.5 text-[11px]">
            {[{ n: 1, label: tx('people:uploadFile') }, { n: 2, label: tx('people:mapPreview') }, { n: 3, label: tx('common:done') }].map((s, i) => {
              const state = importResult ? 3 : importPreview ? 2 : 1
              const active = s.n === state
              const complete = s.n < state
              return (
                <li key={s.n} className="flex flex-1 items-center last:flex-none">
                  <span className={cn('flex items-center gap-1.5 rounded-full px-2 py-1 font-medium', active ? 'bg-primary text-primary-foreground' : complete ? 'text-green-700' : 'text-gray-400')}>
                    {complete ? <Check className="h-3 w-3" /> : <CircleDot className="h-3 w-3" />}
                    <span className="max-sm:sr-only">{s.label}</span>
                    <span className="sm:hidden">{s.n}</span>
                  </span>
                  {i < 2 && <span className={cn('mx-1 h-px flex-1', complete ? 'bg-green-300' : 'bg-gray-200')} />}
                </li>
              )
            })}
          </ol>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-gray-500">
            <Rich k="people:dropASpreadsheetBelowOrClick" c={{ strong: <strong /> }} />
          </p>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-xs text-gray-400">{tx('people:csvXlsxXlsmMax5MB')}</span>
            <a className="inline-flex items-center whitespace-nowrap text-xs text-primary hover:underline" href={TEMPLATE_HREF} download="employees-import-template.csv">
              <Download className="mr-1 h-3.5 w-3.5" />{' '}{tx('people:downloadCSVTemplate')}
            </a>
          </div>
          <div role="button" tabIndex={0} aria-label={tx('people:uploadEmployeeFile')}
            className={cn('block cursor-pointer rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors',
              dragOver ? 'scale-[1.01] border-primary bg-primary/10' : 'border-gray-300 hover:border-primary/40 hover:bg-primary/5')}
            onClick={() => document.getElementById('emp-import-file')?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') document.getElementById('emp-import-file')?.click() }}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) pickFile(f) }}>
            <input id="emp-import-file" type="file" accept=".csv,.xlsx,.xlsm" className="hidden" onChange={(e) => pickFile(e.target.files?.[0] || null)} />
            <div className={cn('mx-auto flex h-12 w-12 items-center justify-center rounded-full transition-colors', dragOver ? 'bg-primary/15' : 'bg-gray-100')}>
              <FileSpreadsheet className={cn('h-6 w-6', dragOver ? 'text-primary' : 'text-gray-400')} />
            </div>
            <span className="mt-3 block text-sm">
              {dragOver ? <strong className="text-primary">{tx('people:dropToUpload')}</strong> : importFile ? <strong>{importFile.name}</strong> : tx('people:dragACsvXlsxHereOr')}
            </span>
            {!importFile && <span className="mt-1 block text-xs text-gray-400">{tx('people:firstRowMustContainColumnHeaders')}</span>}
          </div>

          {previewMutation.isPending && <p className="mt-3 text-sm text-gray-500">{tx('people:readingFile')}</p>}
          {importError && <p className="mt-3 text-sm text-red-700">{importError}</p>}

          {importPreview && (
            <div className="mt-3 space-y-2 rounded-lg border bg-gray-50/60 p-3 text-sm">
              <p className="text-xs text-gray-500">{tx('people:pluralDetectedAdjustTheColumnMapping', { plural: tx('people:countDataRows', { count: importPreview.total_rows }) })}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {IMPORT_FIELDS.map((field) => (
                  <label key={field} className="flex items-center gap-2 text-xs">
                    <span className="w-24 shrink-0 font-medium text-gray-600">{IMPORT_LABEL[field]}{field === 'name' && <span className="text-red-500"> *</span>}</span>
                    <Select className="h-8 min-w-0 flex-1 text-xs" value={importMap[field] ?? ''} onChange={(e) => setImportMap({ ...importMap, [field]: e.target.value || null })}>
                      <option value="">{tx('people:notImported')}</option>
                      {importPreview.columns.map((c, i) => <option key={`${c}-${i}`} value={c}>{c}</option>)}
                    </Select>
                  </label>
                ))}
              </div>
              {importPreview.preview_rows.length > 0 && (
                <div className="max-h-64 overflow-auto overscroll-contain">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 border-b bg-white text-left text-gray-400">
                      <tr><th className="py-1 pr-2">{tx('common:name')}</th><th className="py-1 pr-2">{tx('common:businessUnit')}</th><th className="py-1 pr-2">{tx('people:department')}</th><th className="py-1 pr-2">{tx('people:country')}</th><th className="py-1">{tx('people:email')}</th></tr>
                    </thead>
                    <tbody className="divide-y">
                      {importPreview.preview_rows.map((r, i) => (
                        <tr key={i}>
                          <td className="max-w-[140px] truncate py-1 pr-2">{r.name || <span className="text-red-500">{tx('people:missing')}</span>}</td>
                          <td className="py-1 pr-2">{(r.business_units || []).join(' / ') || '-'}</td>
                          <td className="py-1 pr-2">{r.department || '-'}</td>
                          <td className="py-1 pr-2">{r.country || '-'}</td>
                          <td className="max-w-[140px] truncate py-1">{r.email || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {importResult && (
            <div className="mt-3 text-sm">
              <p className="text-green-700">{tx('people:importedCreatedCreatedUpdatedUpdatedSkipped', { created: importResult.created, updated: importResult.updated, skipped: importResult.skipped, total_rows: importResult.total_rows })}</p>
              {importResult.errors.length > 0 && <ul className="mt-1 list-inside list-disc text-xs text-gray-500">{importResult.errors.map((e, i) => <li key={i}>{said(e)}</li>)}</ul>}
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>{importResult ? tx('common:close2') : tx('common:cancel')}</Button>
            <Button onClick={() => importRun.mutate()} disabled={!importFile || previewMutation.isPending || importRun.isPending || !!importResult || !importMap.name}>
              {importRun.isPending ? importPreview ? tx('common:importing') : tx('common:importing') : importPreview ? tx('people:importTotalRowsRows', { total_rows: importPreview.total_rows }) : tx('common:import')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>,
    document.body,
  )
}
