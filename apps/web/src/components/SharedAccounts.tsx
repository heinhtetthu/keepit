import { tx } from '@/i18n'
import Rich from '@/i18n/Rich'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, KeyRound, Pencil, Plus, Trash2, Wand2 } from 'lucide-react'
import { dropFrom, errorMessage, optimistic, patchRows, useApi, useEmployees, useSharedAccounts, type ConvertItem, type SharedAccount, type TypedHolder } from '@workspace/core'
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
import { EmployeePicker, EmployeesPicker, Field, useConfirm } from '@/components/assets/shared'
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


/** Does it have a license, still need one, or work without? */
export function LicenseState({ account: a }: { account: SharedAccount }) {
  if (a.licenses) return <Pill tone="blue" icon={<KeyRound />}>{tx('people:countLicenses', { count: a.licenses })}</Pill>
  if (a.needs_license && a.licenses === 0) return <Pill tone="amber">{tx('people:needsALicense')}</Pill>
  return <span className="text-gray-500">{a.needs_license ? tx('people:needed') : tx('people:notNeeded')}</span>
}

/** Everyone who looks after it. `max`: the first few, with the rest as "+2" (hover shows them). */
export function Responsible({ account: a, max }: { account: SharedAccount; max?: number }) {
  if (!a.responsible.length) return <span className="text-gray-400">{tx('common:nobodyYet')}</span>
  // One extra name is shown instead of "+1".
  const shown = max && a.responsible.length > max + 1 ? a.responsible.slice(0, max) : a.responsible
  const rest = a.responsible.slice(shown.length)
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
      {shown.map((p, i) => (
        <span key={p.id} className="inline-flex min-w-0 items-center gap-1.5">
          <span className="truncate"><Link to={`/employees/${p.id}`} className="hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{p.name}</Link>{p.active && i < shown.length - 1 && ','}</span>
          {!p.active && <Badge variant="warning">{tx('people:left')}</Badge>}
        </span>
      ))}
      {rest.length > 0 && <span className="text-xs text-gray-500" title={rest.map((p) => p.name).join(', ')}>+{rest.length}</span>}
    </span>
  )
}

const COLUMNS: Column<SharedAccount>[] = [
  { id: 'name', label: tx('common:name'), sort: 'name', locked: true, render: (a) => (
    <div className="flex min-w-0 items-center gap-2.5"><SharedMark /><TitleCell title={<Link to={`/employees/shared/${a.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{a.name}</Link>} /></div>
  ) },
  { id: 'email', label: tx('people:email'), sort: 'email', render: (a) => <a href={`mailto:${a.email}`} className="hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{a.email}</a> },
  { id: 'license', label: tx('people:license'), sort: 'licenses', render: (a) => <LicenseState account={a} /> },
  { id: 'responsible', label: tx('people:responsible'), sort: 'responsible', render: (a) => <Responsible account={a} max={1} /> },
  { id: 'business_unit', label: tx('common:businessUnit'), sort: 'business_unit', render: (a) => a.business_unit || <span className="text-gray-400">-</span> },
  { id: 'notes', label: tx('common:notes'), render: (a) => a.notes ? <span className="block max-w-xs truncate" title={a.notes}>{a.notes}</span> : <span className="text-gray-400">-</span> },
]
const SORTS: SortDef[] = [{ id: 'name', label: tx('common:name') }, { id: 'email', label: tx('people:email') }, { id: 'licenses', label: tx('people:licenses') }, { id: 'responsible', label: tx('people:responsible') },
  { id: 'business_unit', label: tx('common:businessUnit') }, { id: 'created_at', label: tx('common:recentlyAdded'), kind: 'date' }]
const needs = (a: SharedAccount) => a.needs_license && a.licenses === 0
const orphan = (a: SharedAccount) => !a.responsible.some((p) => p.active)
const names = (a: SharedAccount) => a.responsible.map((p) => p.name)

interface Hand { ids: number[]; to: SharedAccount['responsible'][number]; replace: boolean }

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
  const { data: people = [] } = useEmployees()

  const { data, isLoading, isFetching, error } = useSharedAccounts()
  const { data: typed = [] } = useQuery({ queryKey: ['typed-holders'], queryFn: core.sharedAccounts.typedHolders, enabled: canConvert })
  const all = useMemo(() => data ?? [], [data])
  const fields = useMemo(() => [
    filterField('business_unit', tx('common:businessUnit'), 'business_unit'),
    filterField('responsible', tx('people:responsible'), 'select', [...new Set(all.flatMap(names))].sort()),
  ], [all])
  const inTab = useMemo(() => all.filter((a) => (t.tab === 'needs' ? needs(a) : t.tab === 'orphan' ? orphan(a) : true)), [all, t.tab])
  const view = clientRows(inTab, t, fields, (a, slug) => (slug === 'responsible' ? names(a) : (a as unknown as Record<string, unknown>)[slug] ?? null), (a) => [a.name, a.email, a.business_unit, ...names(a), a.notes].filter(Boolean).join(' '))

  const remove = useMutation({ mutationFn: (id: number) => core.sharedAccounts.remove(id), ...optimistic<number>(qc, dropFrom((id) => id, 'shared-accounts')), onSuccess: refresh })
  const hand = useMutation({
    mutationFn: ({ ids, to, replace }: Hand) => core.sharedAccounts.handOver(ids, [to.id], replace),
    ...optimistic<Hand>(qc, [{ key: ['shared-accounts'], update: (old, { ids, to, replace }) => patchRows(old, ids, (a: SharedAccount) => (
      { ...a, responsible: replace ? [to] : [...a.responsible.filter((p) => p.id !== to.id), to] })) }], (e) => toast.error(errorMessage(e))),
    onSuccess: (d, { to, replace }) => { refresh(); setSelected([]); setOwner(null); toast.success(replace ? tx('people:nowLooksAfterCount', { name: to.name, count: d.updated }) : tx('people:addedToCount', { name: to.name, count: d.updated })) },
  })

  const give = (replace: boolean) => {
    const to = people.find((p) => p.id === owner)
    if (to) hand.mutate({ ids: selected, to: { id: to.id, name: to.name, active: true }, replace })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {typed.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary-soft/40 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-gray-700 max-sm:basis-full"><Rich k="people:pluralWereTypedInAndAre" v={{ count: typed.length, plural: tx('people:countLicenseHolders', { count: typed.length }) }} c={{ b: <b className="text-gray-900" /> }} /></p>
          <Button size="sm" variant="outline" onClick={() => setConverting(true)}><Wand2 className="h-4 w-4" />{tx('common:review')}</Button>
        </div>
      )}
      <TableTabs value={t.tab} onChange={(id) => { t.setTab(id); setSelected([]) }} tabs={[
        { id: 'all', label: tx('common:all'), count: data ? all.length : null },
        { id: 'needs', label: tx('people:needsALicense'), count: data ? all.filter(needs).length : null },
        { id: 'orphan', label: tx('people:nobodyResponsible'), count: data ? all.filter(orphan).length : null },
      ]} />
      <TableToolbar state={t} searchPlaceholder={tx('people:nameEmailResponsible')} filterFields={fields} sorts={SORTS} columns={COLUMNS}
        actions={canManage && <Button size="sm" onClick={() => setEditing('new')}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('people:addSharedAccount')}</span></Button>} />
      <DataTable rows={view.rows} rowKey={(a) => a.id} columns={COLUMNS} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading} fetching={isFetching && !isLoading} error={error ? errorMessage(error) : null}
        onRowClick={(a) => navigate(`/employees/shared/${a.id}`)}
        selected={canManage ? selected : undefined} onSelectedChange={canManage ? (ids) => setSelected(ids as number[]) : undefined}
        actions={(a) => <RowMenu label={tx('people:actionsForName', { name: a.name })} items={[
          { label: tx('common:open'), icon: <AtSign />, onSelect: () => navigate(`/employees/shared/${a.id}`) },
          { label: tx('people:assignALicense'), icon: <KeyRound />, hidden: !canAssign, onSelect: () => setAssigning(a) },
          { label: tx('common:edit'), icon: <Pencil />, hidden: !canManage, onSelect: () => setEditing(a) },
          { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, hidden: !canManage, onSelect: () =>
            confirm(tx('people:deleteSharedAccount'), deleteText(a), () => remove.mutateAsync(a.id).then(() => toast.success(tx('people:nameDeleted', { name: a.name }))), tx('common:delete')) },
        ]} />}
        empty={<EmptyRows icon={<AtSign className="h-9 w-9" />} title={all.length ? tx('people:noSharedAccountsMatch') : tx('people:noSharedAccountsYet')}
          hint={all.length ? tx('common:tryAnotherTabOrClearThe') : tx('people:addAccountsThatBelongToNobody')} />}
        pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('people:sharedAccounts2') }} />

      {selected.length > 0 && canManage && (
        <div className="fixed bottom-20 left-1/2 z-[80] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 animate-sheet-up flex-wrap items-center gap-2 rounded-xl border bg-white/95 px-3 py-2 shadow-xl backdrop-blur lg:bottom-4">
          <span className="mr-1 text-sm font-semibold">{tx('common:countSelected', { count: selected.length })}</span>
          <div className="w-56"><EmployeePicker value={owner} onChange={setOwner} placeholder={tx('people:responsiblePerson')} /></div>
          <Button size="sm" disabled={!owner || hand.isPending} title={tx('people:keepThePeopleAlreadyResponsibleAnd')} onClick={() => give(false)}>{tx('common:add')}</Button>
          <Button size="sm" variant="outline" disabled={!owner || hand.isPending} title={tx('people:makeThisTheOnlyResponsiblePerson')} onClick={() => give(true)}>{tx('people:replaceAll')}</Button>
          <Button variant="ghost" size="sm" className="text-gray-500" onClick={() => setSelected([])}>{tx('common:clear')}</Button>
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
  ? tx('people:deleteNameItsPluralStayAssigned', { name: a.name, plural: tx('people:countLicenses', { count: a.licenses }) })
  : tx('people:deleteNameLicenseHistoryKeepsThe', { name: a.name })

function useUnits() {
  const { data = [] } = useQuery<{ id: number; name: string }[]>({ queryKey: ['business-units'], queryFn: async () => (await api.get('/business-units')).data })
  return data.map((u) => ({ value: u.name, label: u.name }))
}

export function SharedAccountForm({ account, onClose }: { account?: SharedAccount; onClose: () => void }) {
  const core = useApi()
  const refresh = useRefreshHolders()
  const units = useUnits()
  const [f, setF] = useState({
    name: account?.name ?? '', email: account?.email ?? '', business_unit: account?.business_unit ?? '', responsible_ids: account?.responsible.map((p) => p.id) ?? [] as number[],
    needs_license: account?.needs_license ?? false, notes: account?.notes ?? '',
  })
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, name: f.name.trim(), email: f.email.trim(), business_unit: f.business_unit || null, notes: f.notes.trim() || null }
      return account ? core.sharedAccounts.update(account.id, body) : core.sharedAccounts.create(body)
    },
    onSuccess: (a) => { refresh(); toast.success(account ? tx('people:nameUpdated', { name: a.name }) : tx('people:nameAdded', { name: a.name })); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  const renamed = account && !!account.licenses && (f.name.trim() !== account.name || f.email.trim() !== account.email)
  return (
    <Modal title={account ? tx('common:editName', { name: account.name }) : tx('people:newSharedAccount')} subtitle={account ? undefined : tx('people:anAccountNobodyOwnsAloneSuch')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button type="submit" form="shared-account" disabled={!f.name.trim() || !f.email.trim()} loading={save.isPending}>{account ? tx('common:saveChanges') : tx('people:addSharedAccount')}</Button>
    </>}>
      <form id="shared-account" className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate() }}>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{error}</p>}
        <Field label={tx('common:name')} required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={tx('people:eGHR')} autoComplete="off" /></Field>
        <Field label={tx('people:emailAddress')} required><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder={tx('people:hrCompanyCom')} autoComplete="off" /></Field>
        <Field label={tx('people:responsiblePeople')} hint={tx('people:whoLooksAfterItAddAs')}><EmployeesPicker value={f.responsible_ids} onChange={(v) => setF({ ...f, responsible_ids: v })} /></Field>
        <Field label={tx('common:businessUnit')} hint={tx('people:itsLicensesAreChargedHere')}><SearchableSelect options={units} value={f.business_unit} onChange={(v) => setF({ ...f, business_unit: v as string })} placeholder={tx('people:chooseABusinessUnit')} /></Field>
        <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5 sm:col-span-2">
          <div className="min-w-0 flex-1"><p className="text-sm font-medium text-gray-900">{tx('people:needsItsOwnLicense')}</p><p className="text-xs text-gray-500">{tx('people:leaveOffForASharedMailbox')}</p></div>
          <Switch checked={f.needs_license} label={tx('people:needsItsOwnLicense')} onChange={(v) => setF({ ...f, needs_license: v })} />
        </div>
        <Field label={tx('common:notes')} className="sm:col-span-2"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={tx('people:whoHasAccessWhatItIs')} /></Field>
        {renamed && <p className="text-xs text-gray-500 sm:col-span-2">{tx('people:thePluralItHoldsGetThe', { plural: tx('people:countLicenses', { count: account.licenses! }) })}</p>}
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
    onSuccess: () => { refresh(); toast.success(tx('people:licenseAssignedToName', { name: account.name })); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <Modal title={tx('people:assignALicense')} subtitle={`${account.name} · ${account.email}`} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!seat || !date} loading={save.isPending} onClick={() => { setError(''); save.mutate() }}>{tx('common:assign')}</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!isLoading && !free?.length ? (
          <p className="rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-600"><Rich k="people:everyLicenseHasAHolderAdd" v={{ name: account.name }} c={{ a: <Link to="/records" className="text-primary hover:underline" onClick={onClose} /> }} /></p>
        ) : <>
          <Field label={tx('people:freeLicense')}><Combobox value={seat} onChange={setSeat} placeholder={isLoading ? tx('common:loading') : tx('people:chooseALicense')} searchPlaceholder={tx('people:searchProductOrName')}
            options={(free ?? []).map((s) => ({ value: String(s.record_id), label: s.product || s.name, sublabel: [s.record_type_name, s.since && tx('people:freeSinceSince', { since: s.since })].filter(Boolean).join(' · '), keywords: s.name }))} /></Field>
          <Field label={tx('common:effectiveFrom')}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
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
  const [owners, setOwners] = useState<number[]>([])
  const [error, setError] = useState('')
  const set = (i: number, patch: Partial<Draft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const picked = drafts.filter((d) => d.on).length
  const fresh = rows.some((t, i) => drafts[i].on && !t.account_id)
  const save = useMutation({
    mutationFn: () => core.sharedAccounts.convert(rows.flatMap((t, i): ConvertItem[] => {
      const d = drafts[i]
      if (!d.on) return []
      return [{ holder: t.holder, holder_email: t.email, account_id: t.account_id,
        account: t.account_id ? null : { name: d.name.trim(), email: d.email.trim(), needs_license: d.needs_license, business_unit: unit || null, responsible_ids: owners } }]
    })),
    onSuccess: (r) => { refresh(); toast.success(tx('people:pluralLinkedToSharedAccounts', { plural: tx('people:countLicenses', { count: r.linked }) })); onClose() },
    onError: (e) => setError(errorMessage(e)),
  })
  const incomplete = rows.some((t, i) => drafts[i].on && !t.account_id && !(drafts[i].name.trim() && drafts[i].email.includes('@')))
  return (
    <Modal size="lg" title={tx('people:typedLicenseHolders')} subtitle={tx('people:tickTheOnesThatAreShared')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!picked || incomplete} loading={save.isPending} onClick={() => { setError(''); save.mutate() }}>{tx('people:linkPickedHolders', { count: picked, picked: picked || '' })}</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tx('people:errorNothingWasChanged', { error })}</p>}
        <ul className="divide-y rounded-xl border">
          {rows.map((t, i) => {
            const d = drafts[i]
            return (
              <li key={`${t.holder}|${t.email}`} className="p-3">
                <label className="flex cursor-pointer items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={d.on} onChange={(e) => set(i, { on: e.target.checked })} />
                  <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium text-gray-900">{t.holder}</span><span className="block break-all text-xs text-gray-500">{[t.email !== t.holder && t.email, tx('people:countLicenses', { count: t.licenses })].filter(Boolean).join(' · ')}</span></span>
                  {t.account_id && <Pill tone="blue">{tx('people:isAccountName', { account_name: t.account_name })}</Pill>}
                </label>
                {d.on && !t.account_id && (
                  <div className="mt-3 grid animate-pop-in grid-cols-1 gap-3 pl-7 sm:grid-cols-2">
                    <Field label={tx('common:name')} required><Input value={d.name} onChange={(e) => set(i, { name: e.target.value })} /></Field>
                    <Field label={tx('people:emailAddress')} required><Input type="email" value={d.email} onChange={(e) => set(i, { email: e.target.value })} placeholder={tx('people:hrCompanyCom')} /></Field>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {fresh && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-gray-50 p-4 sm:grid-cols-2">
            <Field label={tx('people:responsiblePeople')} hint={tx('people:forAllNewAccountsAboveChange')}><EmployeesPicker value={owners} onChange={setOwners} /></Field>
            <Field label={tx('common:businessUnit')} hint={tx('people:alsoFilledInOnLicensesThat')}><SearchableSelect options={units} value={unit} onChange={(v) => setUnit(v as string)} placeholder={tx('people:chooseABusinessUnit')} /></Field>
          </div>
        )}
        <p className="text-xs text-gray-500">{tx('people:leaveOutsidePeopleSuchAsContractors')}</p>
      </div>
    </Modal>
  )
}
