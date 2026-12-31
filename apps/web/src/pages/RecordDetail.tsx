import { tx, shown, locale } from '@/i18n'
import { useDefaultCurrency } from '@/components/CurrencyInput'
import { ItemUnavailable } from '@/pages/NotFound'
import { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { ArrowLeft, ArrowLeftRight, Archive, Pencil, RefreshCw, RotateCcw, Trash2, UserMinus, UserPlus, BellRing, Banknote, Building2, CalendarCheck, CalendarClock, Clock, CreditCard, FileUp, Info, MapPin, MessageSquare, UserRound } from 'lucide-react'
import api from '@/lib/api'
import SecretReveal from '../components/SecretReveal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import { toast } from '@/components/ui/toaster'
import SearchableSelect from '@/components/SearchableSelect'
import { cn } from '@/lib/utils'
import { apiError, seatFields, todayLocal } from '@/lib/seats'
import { useAuthStore } from '../store/auth'
import { pushRecent } from '../store/recent'
import DynamicForm from '../components/DynamicForm'
import SeatDialog, { type SeatMode } from '../components/SeatDialog'
import { Expiry, Switch } from '../components/DynamicTable'
import type { RecordDetailResponse, RecordType, RecordAssignment } from '../types'
import { Select } from '@/components/ui/select'
import { Entry, Fact, Facts, Logged, Missing, Notes, Pill, Summary, Timeline, daysBetween, lengthOf, totals } from '@/components/assets/LogKit'
import { Tabs } from '@/components/assets/shared'
import { LinkedDocuments, UploadDialog } from '@/components/documents/DocumentDialogs'
import Discussion, { useDiscussionCount } from '@/components/collab/Discussion'
import EntityHistory from '@/components/history/EntityHistory'
import { dropFrom, formatDate, optimistic, useEmployees, useSharedAccounts, writeDateTime } from '@workspace/core'
import { SharedMark } from '@/lib/holders'

interface Renewal {
  id: number
  record_id: number
  renewed_by_name: string | null
  renewed_on?: string | null
  old_date: string | null
  new_date: string
  cost: number | null
  currency: string | null
  payment_method: string | null
  payment_reference: string | null
  location: string | null
  notes: string | null
  renewed_at: string
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'MMK', 'THB', 'SGD', 'JPY', 'CNY']
const PAYMENT_METHODS = ['Card', 'Bank Transfer', 'Cash', 'PayPal', 'Online Payment', 'Cheque', 'Other']
const CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, 'semi-annual': 6, semiannual: 6, yearly: 12, annual: 12, biennial: 24 }
const LEAD_PRESETS = [1, 3, 7, 14, 30, 60, 90]

function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const t = y * 12 + (m - 1) + months
  const ny = Math.floor(t / 12)
  const nm = (t % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Extend the current expiry in whole billing cycles until it is past today. */
function suggestNewExpiry(expiryIso: string, cycle: string | null): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryIso || '')) return ''
  const months = cycle?.trim() ? CYCLE_MONTHS[cycle.trim().toLowerCase()] : 12
  if (!months) return ''
  let d = expiryIso
  for (let guard = 0; d <= todayLocal() && guard < 600; guard++) d = addMonthsIso(d, months)
  return d === expiryIso ? addMonthsIso(d, months) : d
}

const textareaCls = 'flex min-h-[70px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const HISTORY_TABS = ['ownership', 'renewals', 'documents', 'discussion', 'activity'] as const
type HistoryTab = typeof HISTORY_TABS[number]

export default function RecordDetail() {
  const { typeSlug, id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuthStore()
  const isAdmin = !!user?.is_superuser
  const [showEdit, setShowEdit] = useState(false)
  const [showRenew, setShowRenew] = useState(false)
  const [seatMode, setSeatMode] = useState<SeatMode | null>(null)
  const [params, setParams] = useSearchParams()  // the bell and tasks link to ?tab=discussion
  const historyTab = HISTORY_TABS.find((t) => t === params.get('tab')) ?? 'ownership'
  const setHistoryTab = (t: HistoryTab) => setParams((p) => { p.set('tab', t); return p }, { replace: true })
  const [uploading, setUploading] = useState(false)
  const talk = useDiscussionCount({ entity_type: 'record', entity_id: Number(id) || 0 })
  const [editingRenewal, setEditingRenewal] = useState<Renewal | null>(null)
  const [editingAssignment, setEditingAssignment] = useState<RecordAssignment | null>(null)

  const { data: record, isLoading, error: loadError, refetch } = useQuery<RecordDetailResponse>({
    queryKey: ['record', id],
    queryFn: async () => (await api.get(`/records/${id}`)).data,
    enabled: !!id,
    retry: 1,
  })
  const { data: recordTypes } = useQuery<RecordType[]>({
    queryKey: ['record-types'],
    queryFn: async () => (await api.get('/record-types')).data,
  })
  const recordType = recordTypes?.find((t) => t.id === record?.record_type_id)
  const tracked = !!recordType?.track_ownership

  const { data: renewals = [] } = useQuery<Renewal[]>({
    queryKey: ['record-renewals', id],
    queryFn: async () => (await api.get(`/records/${id}/renewals`)).data,
    enabled: !!id,
  })
  const { data: ownership = [] } = useQuery<RecordAssignment[]>({
    queryKey: ['record-assignments', id],
    queryFn: async () => (await api.get(`/records/${id}/assignments`)).data,
    enabled: !!id && tracked,
    retry: 1,
  })
  // Names in employee fields link to that person's page; seat holders open on their License seats tab.
  const { data: people = [] } = useEmployees(true)
  const { data: sharedAccounts = [] } = useSharedAccounts()
  const { data: calendar } = useQuery<{ today: string }>({
    queryKey: ['application-calendar'],
    queryFn: async () => (await api.get('/settings/calendar')).data,
  })

  const refresh = () => {
    for (const key of [['record', id], ['record-renewals', id], ['record-assignments', id], ['records'], ['records-summary'], ['dashboard']]) {
      qc.invalidateQueries({ queryKey: key })
    }
  }
  const fail = (fallback: string) => (err: unknown) => toast.error(apiError(err, fallback))

  const setField = useMutation({
    mutationFn: async ({ fieldId, value }: { fieldId: number; value: unknown }) => api.put(`/records/${id}`, { values: [{ field_id: fieldId, value }] }),
    ...optimistic<{ fieldId: number; value: unknown }>(qc, [{ key: ['record', id], update: (old, v) => ({
      ...old, values: old.values.map((x: RecordDetailResponse['values'][number]) => (x.field_id === v.fieldId ? { ...x, value: v.value } : x)) }) }], fail(tx('records:couldNotUpdate'))),
    onSuccess: () => refresh(),
  })
  const setRenewBefore = useMutation({
    mutationFn: async (days: number | null) => api.put(`/records/${id}/renewal-options`, { renew_before_days: days }),
    ...optimistic<number | null>(qc, [{ key: ['record', id], update: (old, days) => ({ ...old, renew_before_days: days }) }], fail(tx('records:couldNotUpdateRenewalTiming'))),
    onSuccess: () => refresh(),
  })
  const lifecycle = useMutation({
    mutationFn: async (kind: 'archive' | 'restore' | 'delete') =>
      kind === 'delete' ? api.delete(`/records/${id}`) : api.post(`/records/${id}/${kind}`),
    onSuccess: (_d, kind) => {
      refresh()
      if (kind === 'restore') { toast.success(tx('records:recordRestored')); return }
      toast.success(kind === 'archive' ? tx('records:recordArchived') : tx('records:movedToTrash'))
      navigate(`/records/${typeSlug || record?.record_type_slug}`)
    },
    onError: fail(tx('records:actionFailed')),
  })
  const deleteRenewal = useMutation({
    mutationFn: async (renewalId: number) => api.delete(`/records/${id}/renewals/${renewalId}`),
    ...optimistic<number>(qc, dropFrom((x) => x, 'record-renewals'), fail(tx('records:couldNotDeleteRenewalEntry'))),
    onSuccess: () => { refresh(); toast.success(tx('records:renewalEntryDeleted')) },
  })
  const deleteAssignment = useMutation({
    mutationFn: async (assignmentId: number) => api.delete(`/records/${id}/assignments/${assignmentId}`),
    ...optimistic<number>(qc, dropFrom((x) => x, 'record-assignments'), fail(tx('records:couldNotDeleteHistoryEntry'))),
    onSuccess: () => { refresh(); toast.success(tx('records:historyEntryDeleted')) },
  })

  useEffect(() => {
    if (!record) return
    const rt = recordTypes?.find((t) => t.id === record.record_type_id)
    pushRecent({
      url: `/records/${rt?.slug || typeSlug || 'records'}/${record.id}`,
      label: record.name,
      sublabel: rt?.name ? tx('records:nameRecord', { name: rt.name }) : tx('common:record'),
      kind: 'record',
      icon: rt?.icon ?? null,
    })
  }, [record?.id, record?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <div className="text-gray-500">{tx('common:loading')}</div>
  if (!record) return <ItemUnavailable error={loadError} onRetry={refetch} />

  const canInType = useAuthStore.getState().canInType
  const canEdit = canInType('record.edit', record.record_type_id) && !record.archived
  const canDelete = canInType('record.delete', record.record_type_id)
  const sf = seatFields(recordType)
  const values = record.values || []
  const valueOf = (fieldId?: number) => values.find((v) => v.field_id === fieldId)?.value
  const holder = tracked ? (valueOf(sf.assignee?.id) as string | undefined) || null : null
  const email = tracked ? (valueOf(sf.email?.id) as string | undefined) || null : null
  const product = (valueOf(sf.product?.id) as string | undefined) || null
  const expiry = sf.expiry ? (valueOf(sf.expiry.id) as string | undefined) || null : null
  const autoOn = sf.autoRenew ? valueOf(sf.autoRenew.id) === true : null
  const cost = valueOf(sf.cost?.id)
  const currency = valueOf(sf.currency?.id)
  const cycleField = values.find((v) => /billing[-_ ]?cycle|renewal[-_ ]?cycle/i.test(v.field_slug || v.field_name))
  const cycleValue = (cycleField?.value as string | undefined) || undefined
  const since = ownership[0]?.effective_date?.slice(0, 10)
  const shownInHeader = new Set([sf.assignee?.id, sf.email?.id, sf.expiry?.id, sf.autoRenew?.id, sf.currency?.id, sf.cost?.id, cycleField?.field_id].filter(Boolean) as number[])
  if (!tracked) { shownInHeader.delete(sf.assignee?.id as number); shownInHeader.delete(sf.email?.id as number) }
  const backTo = `/records/${typeSlug || record.record_type_slug}`
  const personId = (name?: string | null, known?: number | null) => known ?? (name ? people.find((p) => p.name === name)?.id ?? null : null)
  const personLink = (id: number | null) => (id ? `/employees/${id}?tab=${tracked ? 'seats' : 'assets'}` : null)
  /** The page of a holder: an employee or a shared account, by the linked id or else by name. */
  const holderPage = (name?: string | null, entry?: RecordAssignment | null) => {
    if (!entry?.employee_id) {
      const shared = entry?.shared_account_id ?? (name ? sharedAccounts.find((a) => a.name === name)?.id : null)
      if (shared) return `/employees/shared/${shared}`
    }
    return personLink(personId(name, entry?.employee_id))
  }
  const holderLink = holderPage(holder, ownership[0]?.employee_name === holder ? ownership[0] : null)
  const heldByShared = !!holderLink?.startsWith('/employees/shared/')
  const canUpload = useAuthStore.getState().hasPermission('document.upload')
  const canSeeDocs = useAuthStore.getState().hasPermission('document.view')
  const shownHistoryTab: HistoryTab = (!tracked && historyTab === 'ownership') || (!canSeeDocs && historyTab === 'documents') ? 'renewals' : historyTab
  const showTab = (t: HistoryTab) => { setHistoryTab(t); window.document.getElementById('record-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const endOf = (i: number) => (i === 0 ? null : ownership[i - 1].effective_date.slice(0, 10))
  const nobody = (n?: string | null) => !n || n === 'Unassigned'

  return (
    <div className="space-y-4">
      {record.archived && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
          {tx('records:thisRecordIsArchivedAndHidden')}
          {canDelete && <Button variant="outline" size="sm" onClick={() => lifecycle.mutate('restore')}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />{tx('common:restore')}</Button>}
        </div>
      )}

      {/* Header */}
      <div className="space-y-2">
        <Link to={backTo} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
          <ArrowLeft className="h-4 w-4" /> {record.record_type_name}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="min-w-0 text-xl sm:text-2xl font-semibold tracking-tight text-gray-900 break-words">{tracked && product ? product : record.name}</h1>
          <div className="flex max-w-full items-center gap-2 max-sm:gap-1.5 max-sm:[&>button]:px-2.5">
            {canEdit && record.reminder_field_id && (
              <Button onClick={() => setShowRenew(true)}><RefreshCw className="mr-1.5 h-4 w-4" />{tx('common:renew')}</Button>
            )}
            {canEdit && <Button variant="outline" onClick={() => setShowEdit(true)}><Pencil className="mr-1.5 h-4 w-4" />{tx('common:edit')}</Button>}
            <Button variant="outline" onClick={() => showTab('discussion')}><MessageSquare className="h-4 w-4" />{tx('common:discuss')}</Button>
            <RowMenu label={tx('common:moreActions')} items={[
              { label: tx('common:uploadDocuments'), icon: <FileUp />, hidden: record.archived || !canUpload, onSelect: () => setUploading(true) },
              { label: tx('records:archive'), icon: <Archive />, hidden: !canDelete || record.archived, onSelect: () => { if (confirm(tx('records:archiveName', { name: record.name }))) lifecycle.mutate('archive') } },
              { label: tx('records:moveToTrash'), icon: <Trash2 />, danger: true, hidden: !canDelete, onSelect: () => { if (confirm(tx('records:moveThisRecordToTrashYou'))) lifecycle.mutate('delete') } },
            ]} />
          </div>
        </div>
      </div>

      {/* Seat holder */}
      {tracked && (
        <section className="flex flex-col gap-4 rounded-xl border bg-white p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {holderLink ? <Link to={holderLink} aria-label={tx('records:openHolder', { holder })} className="rounded-full">{heldByShared ? <SharedMark size="lg" /> : <Avatar name={holder} size="lg" />}</Link> : <Avatar name={holder} size="lg" />}
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{tx('records:assignedTo')}</p>
              <p className={cn('truncate text-lg font-semibold', !holder && 'italic text-gray-400')}>
                {holderLink ? <Link to={holderLink} title={heldByShared ? tx('records:openThisSharedAccount') : tx('records:openTheirLicenseSeats')} className="hover:text-primary hover:underline">{holder}</Link> : holder || tx('records:unassigned')}
              </p>
              <p className="truncate text-sm text-gray-500">
                {[heldByShared && tx('common:sharedAccount'), email, valueOf(sf.businessUnit?.id) as string, since && tx('records:sinceDate', { date: since })].filter(Boolean).join(' · ') || tx('records:giveThisSeatToSomeone')}
              </p>
            </div>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button variant={holder ? 'outline' : 'default'} onClick={() => setSeatMode('reassign')}><UserPlus className="mr-1.5 h-4 w-4" />{holder ? tx('common:reassign') : tx('common:assign')}</Button>
              <Button variant="outline" onClick={() => setSeatMode('swap')}><ArrowLeftRight className="mr-1.5 h-4 w-4" />{tx('records:swap')}</Button>
              {holder && <Button variant="outline" className="text-red-600 hover:bg-red-50" onClick={() => setSeatMode('unassign')}><UserMinus className="mr-1.5 h-4 w-4" />{tx('common:unassign')}</Button>}
            </div>
          )}
        </section>
      )}

      {/* Renewal strip */}
      {(sf.expiry || sf.autoRenew || sf.cost) && (
        <section className="grid grid-cols-1 divide-y rounded-xl border bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {sf.expiry && (
            <div className="p-4">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">{tx('common:expires')}</p>
              <Expiry date={expiry} today={calendar?.today} />
              {canEdit && (
                <Select
                  className="mt-2 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-gray-600"
                  value={record.renew_before_days ?? ''}
                  disabled={setRenewBefore.isPending}
                  onChange={(e) => setRenewBefore.mutate(e.target.value === '' ? null : Number(e.target.value))}
                  aria-label={tx('records:whenToRenew')}
                  title={tx('records:whenAutoRenewRunsOrWhen')}
                >
                  <option value="">{recordType?.renew_before_days ? tx('records:typeDefaultRenewBeforeDaysDays', { renew_before_days: recordType.renew_before_days }) : tx('records:renewOnTheExpiryDate')}</option>
                  {record.renew_before_days != null && !LEAD_PRESETS.includes(record.renew_before_days) && (
                    <option value={record.renew_before_days}>{tx('records:renewRenewBeforeDaysDaysEarly', { renew_before_days: record.renew_before_days })}</option>
                  )}
                  {LEAD_PRESETS.map((n) => <option key={n} value={n}>{n === 7 ? tx('records:renew1WeekEarly') : n === 14 ? tx('records:renew2WeeksEarly') : tx('records:renewCountDaysEarly', { count: n })}</option>)}
                </Select>
              )}
            </div>
          )}
          {sf.autoRenew && (
            <div className="p-4">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">{tx('common:autoRenew')}</p>
              <div className="flex items-center gap-2.5">
                <Switch
                  checked={!!autoOn}
                  disabled={!canEdit || setField.isPending}
                  onChange={(v) => setField.mutate({ fieldId: sf.autoRenew!.id, value: v }, { onSuccess: () => toast.success(v ? tx('common:autoRenewOn') : tx('records:autoRenewOff')) })}
                  label={tx('common:autoRenew')}
                />
                <span className="text-sm font-medium">{autoOn ? tx('common:on') : tx('common:off')}</span>
              </div>
              <p className={cn('mt-1.5 flex items-start gap-1 text-xs', autoOn ? 'text-gray-500' : 'text-amber-700')}>
                {!autoOn && <BellRing className="mt-px h-3.5 w-3.5 shrink-0" />}
                {autoOn ? tx('records:renewsItselfOnTheExpiryDate') : tx('records:youWillGetAnAlertBefore')}
              </p>
            </div>
          )}
          {sf.cost && (
            <div className="p-4">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">{tx('common:cost')}</p>
              <p className="text-lg font-semibold tabular-nums">{cost != null && cost !== '' ? `${Number(cost).toLocaleString(locale())} ${currency || ''}` : '-'}</p>
              {cycleValue && <p className="text-xs text-gray-500">{cycleValue}</p>}
            </div>
          )}
        </section>
      )}

      {/* All other fields */}
      <section className="rounded-xl border bg-white">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">{tx('common:details')}</h2>
        <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          {values.filter((v) => !shownInHeader.has(v.field_id)).map((v) => (
            <div key={v.field_id} className="flex justify-between gap-4 border-b border-gray-100 px-4 py-2.5 text-sm last:border-0">
              <dt className="text-gray-500">{v.field_name}</dt>
              <dd className="min-w-0 break-words text-right font-medium">
                {v.field_type === 'secret' ? <SecretReveal recordId={record.id} fieldId={v.field_id} />
                  : v.field_type === 'boolean' ? (v.value ? tx('common:yes') : tx('common:no'))
                    : v.field_type === 'url' && v.value ? <a href={String(v.value)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{String(v.value)}</a>
                    : v.field_type === 'employee' && v.value && holderPage(String(v.value)) ? <Link to={holderPage(String(v.value))!} className="text-primary hover:underline">{v.display_value || String(v.value)}</Link>
                      : (v.display_value || String(v.value ?? '-'))}
              </dd>
            </div>
          ))}
          {tracked && <div className="flex justify-between gap-4 px-4 py-2.5 text-sm"><dt className="text-gray-500">{tx('common:recordName')}</dt><dd className="text-right font-medium">{record.name}</dd></div>}
          <div className="flex justify-between gap-4 px-4 py-2.5 text-sm text-gray-400"><dt>{tx('common:lastUpdated')}</dt><dd>{writeDateTime(new Date(record.updated_at))}</dd></div>
        </dl>
      </section>

      {/* History, documents and discussion */}
      <section id="record-tabs" className="scroll-mt-4 space-y-4">
        <Tabs value={shownHistoryTab} onChange={setHistoryTab} tabs={[
          ...(tracked ? [{ key: 'ownership' as const, label: tx('records:whoHadIt'), count: ownership.length }] : []),
          { key: 'renewals' as const, label: tx('common:renewals'), count: renewals.length },
          ...(canSeeDocs ? [{ key: 'documents' as const, label: tx('common:documents') }] : []),
          { key: 'discussion' as const, label: tx('common:discussion'), count: talk },
          { key: 'activity' as const, label: tx('common:activity') },
        ]} />
        {shownHistoryTab === 'activity' && <EntityHistory entity="record" id={record.id} />}
        {shownHistoryTab === 'discussion' && <Discussion item={{ entity_type: 'record', entity_id: record.id }} />}
        {shownHistoryTab === 'documents' && <LinkedDocuments link={{ entity_type: 'record', entity_id: record.id }} label={record.name} />}
        {shownHistoryTab === 'ownership' && (ownership.length === 0 ? <p className="py-8 text-center text-sm text-gray-400">{tx('records:nobodyHasHadThisYet')}</p> : (
          <div className="animate-page-in space-y-4">
            <Summary items={[
              { label: tx('common:hasItNow'), value: <span className="text-base">{nobody(ownership[0].employee_name) ? tx('common:nobody') : ownership[0].employee_name}</span>, hint: tx('common:forLengthOf', { lengthOf: lengthOf(daysBetween(ownership[0].effective_date, todayLocal())) }) },
              { label: tx('records:changes'), value: ownership.length },
              { label: tx('records:differentHolders'), value: new Set(ownership.filter((a) => !nobody(a.employee_name)).map((a) => a.employee_id ?? a.employee_name.toLowerCase())).size },
              { label: tx('records:firstEntry'), value: <span className="text-base">{formatDate(ownership[ownership.length - 1].effective_date.slice(0, 10))}</span> },
            ]} />
            <Timeline title={tx('records:whoHadIt')} count={ownership.length}>
              {ownership.map((a, i) => {
                const from = a.effective_date.slice(0, 10)
                const until = endOf(i)
                const free = nobody(a.employee_name)
                const to = free ? null : holderPage(a.employee_name, a)
                return (
                  <Entry key={a.id} open={i === 0} label={a.employee_name} dot={<UserRound className={i === 0 && !free ? 'text-blue-600' : 'text-gray-400'} />}
                    leading={to?.startsWith('/employees/shared/') ? <SharedMark size="sm" /> : <Avatar name={free ? null : a.employee_name} size="sm" />}
                    title={to ? <Link to={to} className="hover:text-primary hover:underline">{a.employee_name}</Link> : <span className={cn(free && 'italic text-gray-500')}>{a.employee_name}</span>}
                    sub={until ? tx('common:dateToDate2LengthOf', { date: formatDate(from), date2: formatDate(until), lengthOf: lengthOf(daysBetween(from, until || todayLocal())) }) : tx('common:dateToNowLengthOf', { date: formatDate(from), lengthOf: lengthOf(daysBetween(from, until || todayLocal())) })}
                    pills={<>{i === 0 && <Pill tone={free ? 'gray' : 'blue'}>{free ? tx('records:freeNow') : tx('common:hasItNow')}</Pill>}{a.business_unit && <Pill tone="gray">{a.business_unit}</Pill>}</>}
                    actions={isAdmin && <RowMenu label={tx('records:correctEntry')} items={[
                      { label: tx('records:correctEntry'), icon: <Pencil />, onSelect: () => setEditingAssignment(a) },
                      { label: tx('records:deleteEntry'), icon: <Trash2 />, danger: true, onSelect: () => { if (confirm(tx('records:deleteTheEntryForEmployeeName', { employee_name: a.employee_name, from }))) deleteAssignment.mutate(a.id) } },
                    ]} />}>
                    <Facts>
                      <Fact icon={<CalendarCheck />} label={tx('records:from')}>{formatDate(from)}</Fact>
                      <Fact icon={<CalendarClock />} label={tx('common:until')}>{until ? formatDate(until) : tx('records:now')}</Fact>
                      <Fact icon={<Clock />} label={tx('records:length')}>{tx('common:countDays', { count: daysBetween(from, until || todayLocal()) })}</Fact>
                      <Fact icon={<Building2 />} label={tx('common:businessUnit')}>{a.business_unit || <Missing />}</Fact>
                      <Fact icon={<Info />} label={tx('common:reason')}>{shown(a.reason) || <Missing />}</Fact>
                      <Fact icon={<Banknote />} label={tx('common:cost')}>{a.cost != null ? `${a.cost.toLocaleString(locale())} ${a.currency || ''}` : <Missing />}</Fact>
                    </Facts>
                    <Notes text={a.notes} />
                    <Logged at={a.created_at} />
                  </Entry>
                )
              })}
            </Timeline>
          </div>
        ))}
        {shownHistoryTab === 'renewals' && (renewals.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400">{record.reminder_field_id ? tx('records:noRenewalsYet') : tx('records:thisRecordTypeHasNoExpiry')}</p>
        ) : (
          <div className="animate-page-in space-y-4">
            <Summary items={[
              { label: tx('common:renewals'), value: renewals.length, hint: tx('records:countAutomatic', { count: renewals.filter((r) => !r.renewed_by_name).length }) },
              { label: tx('records:runsUntil'), value: <span className="text-base">{formatDate(renewals[0].new_date.slice(0, 10))}</span> },
              { label: tx('records:spentOnRenewals'), value: <span className="text-base">{totals(renewals)}</span> },
              { label: tx('records:lastRenewed'), value: <span className="text-base">{formatDate((renewals[0].renewed_on || renewals[0].renewed_at).slice(0, 10))}</span> },
            ]} />
            <Timeline title={tx('records:renewalHistory')} count={renewals.length}>
              {renewals.map((r, i) => {
                const on = (r.renewed_on || r.renewed_at).slice(0, 10)
                const price = r.cost != null ? `${r.cost.toLocaleString(locale())} ${r.currency || ''}`.trim() : null
                return (
                  <Entry key={r.id} open={i === 0} label={tx('records:renewalOfDate', { date: formatDate(on) })} dot={<RefreshCw className="text-green-600" />}
                    eyebrow={tx('records:renewedDate', { date: formatDate(on) })} title={tx('common:untilDate', { date: formatDate(r.new_date.slice(0, 10)) })}
                    sub={[price, r.payment_method].filter(Boolean).join(' · ') || tx('records:noCostRecorded')}
                    pills={r.renewed_by_name ? <Pill tone="gray">{r.renewed_by_name}</Pill> : <Pill tone="blue">{tx('records:automatic')}</Pill>}
                    actions={isAdmin && <RowMenu label={tx('records:correctRenewal')} items={[
                      { label: tx('records:correctEntry'), icon: <Pencil />, onSelect: () => setEditingRenewal(r) },
                      { label: tx('records:deleteEntry'), icon: <Trash2 />, danger: true, onSelect: () => { if (confirm(tx('records:deleteThisRenewalIfItIs', { value: r.old_date?.slice(0, 10) || tx('records:thePreviousDate') }))) deleteRenewal.mutate(r.id) } },
                    ]} />}>
                    <Facts>
                      <Fact icon={<CalendarClock />} label={tx('records:expiryBefore')}>{r.old_date ? formatDate(r.old_date.slice(0, 10)) : <Missing />}</Fact>
                      <Fact icon={<CalendarCheck />} label={tx('records:expiryAfter')}>{formatDate(r.new_date.slice(0, 10))}</Fact>
                      <Fact icon={<Banknote />} label={tx('common:cost')}>{price ?? <Missing />}</Fact>
                      <Fact icon={<CreditCard />} label={tx('records:paidBy')}>{[r.payment_method, r.payment_reference].filter(Boolean).join(' · ') || <Missing />}</Fact>
                      <Fact icon={<UserRound />} label={tx('records:renewedBy')}>{r.renewed_by_name || tx('common:autoRenew')}</Fact>
                      {r.location && <Fact icon={<MapPin />} label={tx('common:location')}>{r.location}</Fact>}
                    </Facts>
                    <Notes text={r.notes} />
                    <Logged at={r.renewed_at} />
                  </Entry>
                )
              })}
            </Timeline>
          </div>
        ))}
      </section>
      {uploading && <UploadDialog link={{ entity_type: 'record', entity_id: record.id }} linkLabel={record.name} onClose={() => setUploading(false)} onUploaded={() => setHistoryTab('documents')} />}

      {showEdit && recordType && (
        <DynamicForm
          recordType={recordType}
          record={{ updated_at: record.updated_at, id: record.id, name: record.name, status: record.status, values: Object.fromEntries(values.map((v) => [v.field_slug, v.value])) }}
          onClose={() => setShowEdit(false)}
          onSaved={refresh}
        />
      )}
      {seatMode && recordType && (
        <SeatDialog mode={seatMode} recordType={recordType} seat={{ id: record.id, name: record.name, holder, product }} onClose={() => setSeatMode(null)} />
      )}
      {showRenew && (
        <RenewDialog
          record={record}
          recordType={recordType}
          expiry={expiry}
          cycle={cycleValue ?? null}
          lastRenewal={renewals[0]}
          cost={cost}
          currency={currency as string | undefined}
          onClose={() => setShowRenew(false)}
          onDone={refresh}
        />
      )}
      {editingRenewal && <RenewalCorrection recordId={record.id} renewal={editingRenewal} onClose={() => setEditingRenewal(null)} onDone={refresh} />}
      {editingAssignment && <AssignmentCorrection recordId={record.id} entry={editingAssignment} onClose={() => setEditingAssignment(null)} onDone={refresh} />}
    </div>
  )
}

/** Keep a value choosable even when the type's own list does not have it. */
const withOption = (options: { value: string; label: string }[], value: string) =>
  !value || options.some((o) => o.value === value) ? options : [{ value, label: value }, ...options]

function RenewDialog({ record, recordType, expiry, cycle, lastRenewal, cost, currency, onClose, onDone }: {
  record: RecordDetailResponse
  recordType: RecordType | undefined
  expiry: string | null
  cycle: string | null
  lastRenewal?: Renewal
  cost: unknown
  currency?: string
  onClose: () => void
  onDone: () => void
}) {
  const optionsOf = (slug: string, fallback: string[]) => {
    const f = recordType?.fields?.find((x) => x.slug === slug)
    return f?.options?.length ? f.options.map((o) => ({ value: o.value, label: o.label })) : fallback.map((v) => ({ value: v, label: v }))
  }
  const defaultCurrency = useDefaultCurrency()
  const [form, setForm] = useState({
    new_date: suggestNewExpiry(expiry?.slice(0, 10) || '', cycle),
    renewed_on: todayLocal(),
    cost: String(lastRenewal?.cost ?? (cost ?? '')),
    currency: (lastRenewal?.currency || currency || null) as string | null,
    payment_method: '',
    payment_reference: '',
    notes: '',
  })
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: async () => api.post(`/records/${record.id}/renew`, {
      new_date: form.new_date,
      renewed_on: form.renewed_on || undefined,
      cost: form.cost === '' ? null : Number(form.cost),
      currency: (form.currency ?? defaultCurrency) || null,
      payment_method: form.payment_method || null,
      payment_reference: form.payment_reference.trim() || null,
      notes: form.notes.trim() || null,
    }),
    onSuccess: () => { onDone(); toast.success(tx('records:renewedUntilNewDate', { new_date: form.new_date })); onClose() },
    onError: (err) => setError(apiError(err, tx('records:failedToRenew'))),
  })
  return (
    <Modal
      title={tx('records:recordARenewal')}
      subtitle={record.name}
      onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button><Button disabled={!form.new_date || save.isPending} loading={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tx('common:saving') : tx('common:renew')}</Button></>}
    >
      <div className="space-y-4">
        {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-sm font-medium">{tx('common:newExpiryDate')}</span>
            <Input type="date" required value={form.new_date} onChange={(e) => setForm({ ...form, new_date: e.target.value })} />
            <span className="block text-xs text-gray-400">{tx('records:currentlyValueValue2', { value: expiry?.slice(0, 10) || tx('records:notSet'), value2: cycle ? ` · ${cycle}` : '' })}</span>
          </label>
          <label className="space-y-1">
            <span className="text-sm font-medium">{tx('common:renewedOn')}</span>
            <Input type="date" value={form.renewed_on} onChange={(e) => setForm({ ...form, renewed_on: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className="text-sm font-medium">{tx('common:cost')}</span>
            <Input type="number" step="any" min={0} value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
          </label>
          <div className="space-y-1">
            <span className="text-sm font-medium">{tx('common:currency')}</span>
            <SearchableSelect options={withOption(optionsOf('currency', CURRENCIES), form.currency ?? defaultCurrency)} value={form.currency ?? defaultCurrency} onChange={(v) => setForm({ ...form, currency: v as string })} placeholder={tx('common:currency')} />
          </div>
          <div className="space-y-1">
            <span className="text-sm font-medium">{tx('records:paymentMethod')}</span>
            <SearchableSelect options={optionsOf('payment_method', PAYMENT_METHODS).map((o) => ({ ...o, label: shown(o.label) }))} value={form.payment_method} onChange={(v) => setForm({ ...form, payment_method: v as string })} placeholder={tx('common:optional')} />
          </div>
          <label className="space-y-1">
            <span className="text-sm font-medium">{tx('records:cardReference')}</span>
            <Input value={form.payment_reference} onChange={(e) => setForm({ ...form, payment_reference: e.target.value })} placeholder={tx('records:eGKBZVisa4242')} />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-medium">{tx('common:notes')}</span>
          <textarea className={textareaCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </label>
      </div>
    </Modal>
  )
}

function RenewalCorrection({ recordId, renewal, onClose, onDone }: { recordId: number; renewal: Renewal; onClose: () => void; onDone: () => void }) {
  const defaultCurrency = useDefaultCurrency()
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: async (payload: unknown) => api.put(`/records/${recordId}/renewals/${renewal.id}`, payload),
    onSuccess: () => { onDone(); toast.success(tx('records:renewalEntryUpdated')); onClose() },
    onError: (err) => setError(apiError(err, tx('records:couldNotUpdateRenewalEntry'))),
  })
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const s = (k: string) => String(fd.get(k) ?? '').trim() || null
    save.mutate({
      new_date: s('new_date'), renewed_on: s('renewed_on'), cost: s('cost') === null ? null : Number(s('cost')),
      currency: s('cost') === null ? renewal.currency : s('currency'), payment_method: s('payment_method'), payment_reference: s('payment_reference'),
      location: renewal.location, notes: s('notes'),
    })
  }
  return (
    <Modal title={tx('records:correctRenewalEntry')} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button><Button type="submit" form="renewal-fix" loading={save.isPending}>{tx('common:save')}</Button></>}>
      <form id="renewal-fix" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {error && <div className="sm:col-span-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:newExpiry')}</span><Input type="date" name="new_date" defaultValue={renewal.new_date} required /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:renewedOn')}</span><Input type="date" name="renewed_on" defaultValue={renewal.renewed_on || ''} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:cost')}</span><Input type="number" step="any" min={0} name="cost" defaultValue={renewal.cost ?? ''} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:currency')}</span><Input key={defaultCurrency} name="currency" defaultValue={renewal.currency || defaultCurrency} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('records:paymentMethod')}</span><Input name="payment_method" defaultValue={renewal.payment_method || ''} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('records:reference')}</span><Input name="payment_reference" defaultValue={renewal.payment_reference || ''} /></label>
        <label className="sm:col-span-2 space-y-1"><span className="text-sm font-medium">{tx('common:notes')}</span><textarea name="notes" className={textareaCls} defaultValue={renewal.notes || ''} /></label>
        <p className="sm:col-span-2 text-xs text-gray-400">{tx('records:ifThisIsTheNewestEntry')}</p>
      </form>
    </Modal>
  )
}

function AssignmentCorrection({ recordId, entry, onClose, onDone }: { recordId: number; entry: RecordAssignment; onClose: () => void; onDone: () => void }) {
  const defaultCurrency = useDefaultCurrency()
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: async (payload: unknown) => api.put(`/records/${recordId}/assignments/${entry.id}`, payload),
    onSuccess: () => { onDone(); toast.success(tx('records:historyEntryUpdated')); onClose() },
    onError: (err) => setError(apiError(err, tx('records:couldNotUpdateHistoryEntry'))),
  })
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const s = (k: string) => String(fd.get(k) ?? '').trim() || null
    save.mutate({
      employee_name: s('employee_name') || 'Unassigned', business_unit: s('business_unit'), effective_date: s('effective_date'),
      cost: s('cost') === null ? null : Number(s('cost')), currency: s('cost') === null ? entry.currency : s('currency'), reason: s('reason'), notes: s('notes'),
    })
  }
  return (
    <Modal title={tx('records:correctHistoryEntry')} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button><Button type="submit" form="assignment-fix" loading={save.isPending}>{tx('common:save')}</Button></>}>
      <form id="assignment-fix" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {error && <div className="sm:col-span-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:holder')}</span><Input name="employee_name" defaultValue={entry.employee_name} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('records:from')}</span><Input type="date" name="effective_date" defaultValue={entry.effective_date.slice(0, 10)} required /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:businessUnit')}</span><Input name="business_unit" defaultValue={entry.business_unit || ''} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:reason')}</span><Input name="reason" defaultValue={entry.reason || ''} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('records:seatCost')}</span><Input type="number" step="any" min={0} name="cost" defaultValue={entry.cost ?? ''} /></label>
        <label className="space-y-1"><span className="text-sm font-medium">{tx('common:currency')}</span><Input key={defaultCurrency} name="currency" defaultValue={entry.currency || defaultCurrency} /></label>
        <label className="sm:col-span-2 space-y-1"><span className="text-sm font-medium">{tx('common:notes')}</span><textarea name="notes" className={textareaCls} defaultValue={entry.notes || ''} /></label>
      </form>
    </Modal>
  )
}
