import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, KeyRound, Pencil, Plus, Trash2, Wand2 } from 'lucide-react'
import { dropFrom, errorMessage, optimistic, patchRows, useApi, useSharedAccounts, type ConvertItem, type SharedAccount, type TypedHolder } from '@workspace/core'
import api from '@/lib/api'
import Modal from '@/components/ui/modal'
import Combobox from '@/components/ui/combobox'
import RowMenu from '@/components/ui/menu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from '@/components/ui/toaster'
import SearchableSelect from '@/components/SearchableSelect'
import { Switch } from '@/components/DynamicTable'
import { EmployeePicker, Field, useConfirm } from '@/components/assets/shared'
import { Pill } from '@/components/assets/LogKit'
import {
  DataTable, EmptyRows, TableTabs, TableToolbar, TitleCell, clientRows, filterField, useTableState, type Column, type SortDef,
} from '@/components/data-table'
import { SharedMark } from '@/lib/holders'
import { todayLocal } from '@/lib/seats'
import { useAuthStore } from '@/store/auth'

/** Everything that shows who holds a license. */
const HOLDER_KEYS = ['shared-accounts', 'shared-account', 'typed-holders', 'free-licenses', 'records', 'record', 'record-assignments', 'records-summary',
  'employee-overview', 'employee-holdings', 'seat-options', 'filter-options', 'dashboard']
export function useRefreshHolders() {
  const qc = useQueryClient()
  return () => { for (const k of HOLDER_KEYS) void qc.invalidateQueries({ queryKey: [k] }) }
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Does it have a license, still need one, or work without? */
export function LicenseState({ account: a }: { account: SharedAccount }) {
  if (a.licenses) return <Pill tone="blue" icon={<KeyRound />}>{plural(a.licenses, 'license')}</Pill>
  if (a.needs_license && a.licenses === 0) return <Pill tone="amber">Needs a license</Pill>
  return <span className="text-gray-500">{a.needs_license ? 'Needed' : 'Not needed'}</span>
}

export function Responsible({ account: a }: { account: SharedAccount }) {
  if (!a.responsible_id) return <span className="text-gray-400">Nobody yet</span>
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Link to={`/employees/${a.responsible_id}`} className="truncate hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{a.responsible_name}</Link>
      {a.responsible_active === false && <Badge variant="warning">Left</Badge>}
    </span>
  )
}

const COLUMNS: Column<SharedAccount>[] = [
  { id: 'name', label: 'Name', sort: 'name', locked: true, render: (a) => (
    <div className="flex min-w-0 items-center gap-2.5"><SharedMark /><TitleCell title={<Link to={`/employees/shared/${a.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{a.name}</Link>} /></div>
  ) },
  { id: 'email', label: 'Email', sort: 'email', render: (a) => <a href={`mailto:${a.email}`} className="hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{a.email}</a> },
  { id: 'license', label: 'License', sort: 'licenses', render: (a) => <LicenseState account={a} /> },
  { id: 'responsible', label: 'Responsible', sort: 'responsible_name', render: (a) => <Responsible account={a} /> },
  { id: 'business_unit', label: 'Business unit', sort: 'business_unit', render: (a) => a.business_unit || <span className="text-gray-400">-</span> },
  { id: 'notes', label: 'Notes', render: (a) => a.notes ? <span className="block max-w-xs truncate" title={a.notes}>{a.notes}</span> : <span className="text-gray-400">-</span> },
]
const SORTS: SortDef[] = [{ id: 'name', label: 'Name' }, { id: 'email', label: 'Email' }, { id: 'licenses', label: 'Licenses' }, { id: 'responsible_name', label: 'Responsible' },
  { id: 'business_unit', label: 'Business unit' }, { id: 'created_at', label: 'Recently added', kind: 'date' }]
const needs = (a: SharedAccount) => a.needs_license && a.licenses === 0
const orphan = (a: SharedAccount) => !a.responsible_id || a.responsible_active === false

export default function SharedAccountsTable() {
  const navigate = useNavigate()
  const core = useApi()
  const qc = useQueryClient()
  const refresh = useRefreshHolders()
  const has = useAuthStore((s) => s.hasPermission)
  const canManage = has('employee.manage')
  const canConvert = canManage && has('record.edit')
  const canAssign = has('record.edit')
  const t = useTableState({ key: 'shared-accounts', defaultSort: 'name', defaultTab: 'all', defaultColumns: ['email', 'license', 'responsible', 'business_unit'] })
  const { confirm, dialog } = useConfirm()
  const [editing, setEditing] = useState<SharedAccount | 'new' | null>(null)
  const [assigning, setAssigning] = useState<SharedAccount | null>(null)
  const [converting, setConverting] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [owner, setOwner] = useState<number | null>(null)

  const { data, isLoading, isFetching, error } = useSharedAccounts()
  const { data: typed = [] } = useQuery({ queryKey: ['typed-holders'], queryFn: core.sharedAccounts.typedHolders, enabled: canConvert })
  const all = useMemo(() => data ?? [], [data])
  const fields = useMemo(() => [
    filterField('business_unit', 'Business unit', 'business_unit'),
    filterField('responsible_name', 'Responsible', 'select', [...new Set(all.map((a) => a.responsible_name).filter((x): x is string => !!x))].sort()),
  ], [all])
  const inTab = useMemo(() => all.filter((a) => (t.tab === 'needs' ? needs(a) : t.tab === 'orphan' ? orphan(a) : true)), [all, t.tab])
  const view = clientRows(inTab, t, fields, (a, slug) => (a as unknown as Record<string, unknown>)[slug] ?? null, (a) => [a.name, a.email, a.business_unit, a.responsible_name, a.notes].filter(Boolean).join(' '))

  const remove = useMutation({ mutationFn: (id: number) => core.sharedAccounts.remove(id), ...optimistic<number>(qc, dropFrom((id) => id, 'shared-accounts')), onSuccess: refresh })
  const hand = useMutation({
    mutationFn: ({ ids, to }: { ids: number[]; to: number }) => core.sharedAccounts.handOver(ids, to),
    ...optimistic<{ ids: number[]; to: number }>(qc, [{ key: ['shared-accounts'], update: (old, { ids, to }) => patchRows(old, ids, (a) => ({ ...a, responsible_id: to })) }], (e) => toast.error(errorMessage(e))),
    onSuccess: (d) => { refresh(); setSelected([]); setOwner(null); toast.success(`${plural(d.updated, 'account')} handed over`) },
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {typed.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary-soft/40 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-gray-700 max-sm:basis-full"><b className="text-gray-900">{plural(typed.length, 'license holder')}</b> {typed.length === 1 ? 'was' : 'were'} typed in and {typed.length === 1 ? 'is' : 'are'} not in Employees. Shared accounts among them can be linked here, with their history.</p>
          <Button size="sm" variant="outline" onClick={() => setConverting(true)}><Wand2 className="h-4 w-4" />Review</Button>
        </div>
      )}
      <TableTabs value={t.tab} onChange={(id) => { t.setTab(id); setSelected([]) }} tabs={[
        { id: 'all', label: 'All', count: data ? all.length : null },
        { id: 'needs', label: 'Needs a license', count: data ? all.filter(needs).length : null },
        { id: 'orphan', label: 'Nobody responsible', count: data ? all.filter(orphan).length : null },
      ]} />
      <TableToolbar state={t} searchPlaceholder="Name, email, responsible…" filterFields={fields} sorts={SORTS} columns={COLUMNS}
        actions={canManage && <Button size="sm" onClick={() => setEditing('new')}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">Add shared account</span></Button>} />
      <DataTable rows={view.rows} rowKey={(a) => a.id} columns={COLUMNS} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading} fetching={isFetching && !isLoading} error={error ? errorMessage(error) : null}
        onRowClick={(a) => navigate(`/employees/shared/${a.id}`)}
        selected={canManage ? selected : undefined} onSelectedChange={canManage ? (ids) => setSelected(ids as number[]) : undefined}
        actions={(a) => <RowMenu label={`Actions for ${a.name}`} items={[
          { label: 'Open', icon: <AtSign />, onSelect: () => navigate(`/employees/shared/${a.id}`) },
          { label: 'Assign a license', icon: <KeyRound />, hidden: !canAssign, onSelect: () => setAssigning(a) },
          { label: 'Edit', icon: <Pencil />, hidden: !canManage, onSelect: () => setEditing(a) },
          { label: 'Delete', icon: <Trash2 />, danger: true, divider: true, hidden: !canManage, onSelect: () =>
            confirm('Delete shared account', deleteText(a), () => remove.mutateAsync(a.id).then(() => toast.success(`${a.name} deleted`)), 'Delete') },
        ]} />}
        empty={<EmptyRows icon={<AtSign className="h-9 w-9" />} title={all.length ? 'No shared accounts match' : 'No shared accounts yet'}
          hint={all.length ? 'Try another tab or clear the filters.' : 'Add accounts that belong to nobody in particular, such as hr@ or finance@, so they can hold licenses.'} />}
        pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: 'shared accounts' }} />

      {selected.length > 0 && canManage && (
        <div className="fixed bottom-20 left-1/2 z-[80] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 animate-sheet-up flex-wrap items-center gap-2 rounded-xl border bg-white/95 px-3 py-2 shadow-xl backdrop-blur lg:bottom-4">
          <span className="mr-1 text-sm font-semibold">{selected.length} selected</span>
          <div className="w-56"><EmployeePicker value={owner} onChange={setOwner} placeholder="New responsible person…" /></div>
          <Button size="sm" disabled={!owner || hand.isPending} loading={hand.isPending} onClick={() => hand.mutate({ ids: selected, to: owner! })}>Hand over</Button>
          <Button variant="ghost" size="sm" className="text-gray-500" onClick={() => setSelected([])}>Clear</Button>
        </div>
      )}
      {editing && <SharedAccountForm account={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {assigning && <AssignLicense account={assigning} onClose={() => setAssigning(null)} />}
      {converting && <ConvertTyped typed={typed} onClose={() => setConverting(false)} />}
      {dialog}
    </div>
  )
}

export const deleteText = (a: SharedAccount) => a.licenses
  ? `Delete ${a.name}? Its ${plural(a.licenses, 'license')} stay assigned to that name. Unassign them first if they should be free.`
  : `Delete ${a.name}? License history keeps the name.`

function useUnits() {
  const { data = [] } = useQuery<{ id: number; name: string }[]>({ queryKey: ['business-units'], queryFn: async () => (await api.get('/business-units')).data })
  return data.map((u) => ({ value: u.name, label: u.name }))
}

export function SharedAccountForm({ account, onClose }: { account?: SharedAccount; onClose: () => void }) {
  const core = useApi()
  const refresh = useRefreshHolders()
  const units = useUnits()
  const [f, setF] = useState({
    name: account?.name ?? '', email: account?.email ?? '', business_unit: account?.business_unit ?? '', responsible_id: account?.responsible_id ?? null as number | null,
    needs_license: account?.needs_license ?? false, notes: account?.notes ?? '',
  })
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, name: f.name.trim(), email: f.email.trim(), business_unit: f.business_unit || null, notes: f.notes.trim() || null }
      return account ? core.sharedAccounts.update(account.id, body) : core.sharedAccounts.create(body)
    },
    onSuccess: (a) => { refresh(); toast.success(account ? `${a.name} updated` : `${a.name} added`); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  const renamed = account && !!account.licenses && (f.name.trim() !== account.name || f.email.trim() !== account.email)
  return (
    <Modal title={account ? `Edit ${account.name}` : 'New shared account'} subtitle={account ? undefined : 'An account nobody owns alone, such as hr@ or finance@'} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button type="submit" form="shared-account" disabled={!f.name.trim() || !f.email.trim()} loading={save.isPending}>{account ? 'Save changes' : 'Add shared account'}</Button>
    </>}>
      <form id="shared-account" className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate() }}>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{error}</p>}
        <Field label="Name" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. HR" autoComplete="off" /></Field>
        <Field label="Email address" required><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="hr@company.com" autoComplete="off" /></Field>
        <Field label="Responsible person" hint="Who looks after it. Offboarding them asks who takes over."><EmployeePicker value={f.responsible_id} onChange={(v) => setF({ ...f, responsible_id: v })} placeholder="Choose an employee…" /></Field>
        <Field label="Business unit" hint="Its licenses are charged here"><SearchableSelect options={units} value={f.business_unit} onChange={(v) => setF({ ...f, business_unit: v as string })} placeholder="Choose a business unit…" /></Field>
        <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5 sm:col-span-2">
          <div className="min-w-0 flex-1"><p className="text-sm font-medium text-gray-900">Needs its own license</p><p className="text-xs text-gray-500">Leave off for a shared mailbox that works without one. When on, it is listed under Needs a license until it has one.</p></div>
          <Switch checked={f.needs_license} label="Needs its own license" onChange={(v) => setF({ ...f, needs_license: v })} />
        </div>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Who has access, what it is for…" /></Field>
        {renamed && <p className="text-xs text-gray-500 sm:col-span-2">The {plural(account.licenses!, 'license')} it holds get the new name and address too.</p>}
      </form>
    </Modal>
  )
}

/** Give the account a license nobody holds. */
export function AssignLicense({ account, onClose }: { account: SharedAccount; onClose: () => void }) {
  const core = useApi()
  const refresh = useRefreshHolders()
  const [seat, setSeat] = useState<string | null>(null)
  const [date, setDate] = useState(todayLocal())
  const [error, setError] = useState('')
  const { data: free, isLoading } = useQuery({ queryKey: ['free-licenses'], queryFn: core.sharedAccounts.freeLicenses })
  const save = useMutation({
    mutationFn: () => api.post(`/records/${seat}/assignments`, { shared_account_id: account.id, effective_date: date, reason: 'Assigned' }),
    onSuccess: () => { refresh(); toast.success(`License assigned to ${account.name}`); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <Modal title="Assign a license" subtitle={`${account.name} · ${account.email}`} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={!seat || !date} loading={save.isPending} onClick={() => { setError(''); save.mutate() }}>Assign</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!isLoading && !free?.length ? (
          <p className="rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-600">Every license has a holder. <Link to="/records" className="text-primary hover:underline" onClick={onClose}>Add one in Records</Link> and choose {account.name} as its holder, or reassign one there.</p>
        ) : <>
          <Field label="Free license"><Combobox value={seat} onChange={setSeat} placeholder={isLoading ? 'Loading…' : 'Choose a license'} searchPlaceholder="Search product or name"
            options={(free ?? []).map((s) => ({ value: String(s.record_id), label: s.product || s.name, sublabel: [s.record_type_name, s.since && `free since ${s.since}`].filter(Boolean).join(' · '), keywords: s.name }))} /></Field>
          <Field label="Effective from"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </>}
      </div>
    </Modal>
  )
}

interface Draft { on: boolean; name: string; email: string; needs_license: boolean }
const nameFrom = (t: TypedHolder) => (t.holder.includes('@') ? t.holder.split('@')[0].replace(/[._-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : t.holder)

/** Typed license holders: tick the ones that are shared accounts. The others (contractors, partners) stay as they are. */
function ConvertTyped({ typed, onClose }: { typed: TypedHolder[]; onClose: () => void }) {
  const core = useApi()
  const refresh = useRefreshHolders()
  const units = useUnits()
  const [rows] = useState(typed)
  const [drafts, setDrafts] = useState<Draft[]>(() => typed.map((t) => ({ on: !!t.account_id, name: nameFrom(t), email: t.email ?? '', needs_license: true })))
  const [unit, setUnit] = useState('')
  const [owner, setOwner] = useState<number | null>(null)
  const [error, setError] = useState('')
  const set = (i: number, patch: Partial<Draft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const picked = drafts.filter((d) => d.on).length
  const fresh = rows.some((t, i) => drafts[i].on && !t.account_id)
  const save = useMutation({
    mutationFn: () => core.sharedAccounts.convert(rows.flatMap((t, i): ConvertItem[] => {
      const d = drafts[i]
      if (!d.on) return []
      return [{ holder: t.holder, holder_email: t.email, account_id: t.account_id,
        account: t.account_id ? null : { name: d.name.trim(), email: d.email.trim(), needs_license: d.needs_license, business_unit: unit || null, responsible_id: owner } }]
    })),
    onSuccess: (r) => { refresh(); toast.success(`${plural(r.linked, 'license')} linked to shared accounts`); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  const incomplete = rows.some((t, i) => drafts[i].on && !t.account_id && !(drafts[i].name.trim() && drafts[i].email.includes('@')))
  return (
    <Modal size="lg" title="Typed license holders" subtitle="Tick the ones that are shared accounts" onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={!picked || incomplete} loading={save.isPending} onClick={() => { setError(''); save.mutate() }}>Link {picked || ''} {picked === 1 ? 'holder' : 'holders'}</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error} Nothing was changed.</p>}
        <ul className="divide-y rounded-xl border">
          {rows.map((t, i) => {
            const d = drafts[i]
            return (
              <li key={`${t.holder}|${t.email}`} className="p-3">
                <label className="flex cursor-pointer items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={d.on} onChange={(e) => set(i, { on: e.target.checked })} />
                  <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium text-gray-900">{t.holder}</span><span className="block break-all text-xs text-gray-500">{[t.email !== t.holder && t.email, plural(t.licenses, 'license')].filter(Boolean).join(' · ')}</span></span>
                  {t.account_id && <Pill tone="blue">Is {t.account_name}</Pill>}
                </label>
                {d.on && !t.account_id && (
                  <div className="mt-3 grid animate-pop-in grid-cols-1 gap-3 pl-7 sm:grid-cols-2">
                    <Field label="Name" required><Input value={d.name} onChange={(e) => set(i, { name: e.target.value })} /></Field>
                    <Field label="Email address" required><Input type="email" value={d.email} onChange={(e) => set(i, { email: e.target.value })} placeholder="hr@company.com" /></Field>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {fresh && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-gray-50 p-4 sm:grid-cols-2">
            <Field label="Responsible person" hint="For all new accounts above; change it later per account"><EmployeePicker value={owner} onChange={setOwner} placeholder="Choose an employee…" /></Field>
            <Field label="Business unit" hint="Also filled in on licenses that have none"><SearchableSelect options={units} value={unit} onChange={(v) => setUnit(v as string)} placeholder="Choose a business unit…" /></Field>
          </div>
        )}
        <p className="text-xs text-gray-500">Leave outside people such as contractors unticked; they stay as they are. Each linked license gets the account's name and address. Dates, costs and earlier holders in Who had it stay the same.</p>
      </div>
    </Modal>
  )
}
