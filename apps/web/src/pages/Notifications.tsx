import Rich from '@/i18n/Rich'
import { tx, said } from '@/i18n'
import { useSessionState } from '@/lib/session-state'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { dropFrom, optimistic, patchRows, writeDate, writeDateTime } from '@workspace/core'
import { AlertTriangle, Bot, CheckCircle2, Clock, Pencil, Plus, RefreshCw, Send, Trash2, XCircle, BellRing } from 'lucide-react'
import api from '@/lib/api'
import { toast } from '@/components/ui/toaster'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import Combobox from '@/components/ui/combobox'
import PeopleChecklist from '@/components/collab/PeopleChecklist'
import {
  DataTable, EmptyRows, TableTabs, TableToolbar, TitleCell, clientRows, csv, filterField, range, useTableState,
  type Column, type SortDef, type TableState,
} from '@/components/data-table'
import { cn } from '@/lib/utils'
import { apiError } from '@/lib/seats'
import { useAuthStore } from '../store/auth'
import type { NotificationRecipient, RecordType, TelegramBot } from '../types'

interface ReminderLog {
  id: number
  record_id: number
  record_name: string | null
  record_type_slug: string | null
  record_type_name: string | null
  rule_name: string | null
  days_before: number | null
  recipient_name: string | null
  scheduled_date: string
  sent_at: string | null
  status: string
  error_message: string | null
  retry_count: number
}

interface Health {
  workers: Record<string, { healthy: boolean; last_success: string | null }>
  counts: Record<string, number>
  attention: string[]
}

type Section = 'activity' | 'recipients' | 'bots'

const STATUS_META: Record<string, { icon: typeof CheckCircle2; tone: string; label: string }> = {
  sent: { icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50', label: tx('activity:delivered') },
  failed: { icon: XCircle, tone: 'text-red-700 bg-red-50', label: tx('common:failed') },
  pending: { icon: Clock, tone: 'text-amber-700 bg-amber-50', label: tx('activity:queued') },
  processing: { icon: Clock, tone: 'text-amber-700 bg-amber-50', label: tx('activity:sending') },
  retry: { icon: Clock, tone: 'text-amber-700 bg-amber-50', label: tx('activity:retrying') },
}
/** Delivery tabs: the status cards at the top pick one. */
const STATUS_TABS: Record<string, string | undefined> = { all: undefined, sent: 'sent', pending: 'pending,processing,retry', failed: 'failed' }
const STATUS_CHOICES = [{ value: 'sent', label: tx('activity:delivered') }, { value: 'failed', label: tx('common:failed') }, { value: 'pending', label: tx('activity:queued') }, { value: 'processing', label: tx('activity:sending') }, { value: 'retry', label: tx('activity:retrying') }]

const dash = <span className="text-gray-400">-</span>
const when = (l: ReminderLog) => l.sent_at || l.scheduled_date
const fmtWhen = (iso: string) => writeDateTime(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function StatusPill({ status }: { status: string }) {
  const m = STATUS_META[status] ?? STATUS_META.pending
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', m.tone)}><m.icon className="h-3 w-3" />{m.label}</span>
}
const ActivePill = ({ active, off = tx('activity:paused') }: { active: boolean; off?: string }) => (
  <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', active ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500')}>{active ? tx('common:active') : off}</span>
)

/** `staff`: the console's own bots and recipients (Keepit staff alerts), without workspace deliveries. */
export default function Notifications({ staff = false }: { staff?: boolean } = {}) {
  const qc = useQueryClient()
  const { hasPermission, user } = useAuthStore()
  const [stored, setSection] = useSessionState<Section>(staff ? 'staff-alerts-section' : 'notifications-section', staff ? 'bots' : 'activity')
  // A link can open a tab: /notifications?section=bots
  const [sp, setSp] = useSearchParams()
  const linked = sp.get('section')
  useEffect(() => {
    if (linked === 'bots' || linked === 'recipients') { setSection(linked); setSp({}, { replace: true }) }
  }, [linked]) // eslint-disable-line react-hooks/exhaustive-deps
  const section: Section = staff && stored === 'activity' ? 'bots' : stored
  const [recipientForm, setRecipientForm] = useState<NotificationRecipient | 'new' | null>(null)
  const [botForm, setBotForm] = useState<TelegramBot | 'new' | null>(null)
  const canAddBots = hasPermission('reminder.create') || hasPermission('bot.create')
  // Managers and administrators choose who else sees a bot; the server decides which bots each person gets.
  const canShareBots = !staff && hasPermission('reminder.edit')
  const seesEveryBot = hasPermission('reminder.edit') || hasPermission('settings.view')
  const canManageRecipients = !!user?.is_superuser
  const deliveries = useTableState({ key: 'deliveries', defaultSort: 'scheduled_date', defaultOrder: 'desc', defaultColumns: ['status', 'timing', 'recipient', 'when'] })

  const { data: health, isFetching } = useQuery<Health>({
    queryKey: ['notification-health', user?.id],
    queryFn: async () => (await api.get('/operations/notifications')).data,
    refetchInterval: 30_000,
    enabled: !staff,
  })
  const { data: bots = [] } = useQuery<TelegramBot[]>({ queryKey: ['telegram-bots'], queryFn: async () => (await api.get('/reminders/bots')).data })
  const { data: recipients = [] } = useQuery<NotificationRecipient[]>({
    queryKey: ['recipients'],
    queryFn: async () => (await api.get('/reminders/recipients?active_only=false')).data,
  })

  const workersOk = health ? Object.values(health.workers).every((w) => w.healthy) : true
  const counts = health?.counts || {}
  const stats: { id: string; label: string; value: number; icon: typeof CheckCircle2; tone: string }[] = [
    { id: 'sent', label: tx('activity:delivered'), value: counts.sent || 0, icon: CheckCircle2, tone: 'text-emerald-600' },
    { id: 'pending', label: tx('activity:queued'), value: (counts.pending || 0) + (counts.processing || 0) + (counts.retry || 0), icon: Clock, tone: 'text-amber-600' },
    { id: 'failed', label: tx('common:failed'), value: counts.failed || 0, icon: XCircle, tone: 'text-red-600' },
  ]

  const refresh = () => ['reminder-logs', 'notification-health', 'recipients', 'telegram-bots'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

  const addButtons = (<>
    {section === 'recipients' && canManageRecipients && <Button size="sm" onClick={() => setRecipientForm('new')}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('activity:addRecipient')}</span></Button>}
    {section === 'bots' && canAddBots && <Button size="sm" onClick={() => setBotForm('new')}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('activity:addBot')}</span></Button>}
  </>)
  const dialogs = (<>
    {recipientForm && <RecipientDialog recipient={recipientForm === 'new' ? null : recipientForm} bots={bots} onClose={() => setRecipientForm(null)} />}
    {botForm && <BotDialog bot={botForm === 'new' ? null : botForm} canShare={canShareBots} onClose={() => setBotForm(null)} />}
  </>)

  if (staff) return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <TableTabs value={section} onChange={(id) => setSection(id as Section)} tabs={[
          { id: 'bots', label: tx('activity:bots'), count: bots.length }, { id: 'recipients', label: tx('activity:recipients'), count: recipients.length },
        ]} />
        <div className="ml-auto flex items-center gap-2">{addButtons}</div>
      </div>
      {section === 'recipients' && <Recipients recipients={recipients} bots={bots} canManage={canManageRecipients} onEdit={(r) => setRecipientForm(r)} />}
      {section === 'bots' && <Bots bots={bots} recipients={recipients} showSharing={canShareBots} seesEvery={seesEveryBot} onEdit={(b) => setBotForm(b)} />}
      {dialogs}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><BellRing className="h-5 w-5 text-gray-600" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{tx('common:notifications')}</h1>
            <p className="truncate text-sm text-gray-500">{tx('activity:telegramAlertsForRenewalsThatNeed')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={refresh}><RefreshCw className={cn('h-3.5 w-3.5 sm:mr-1.5', isFetching && 'animate-spin')} /><span className="max-sm:sr-only">{tx('activity:refresh')}</span></Button>
          {addButtons}
        </div>
      </div>

      {/* Health + delivery presets */}
      <div className="grid shrink-0 grid-cols-2 gap-3 md:grid-cols-4">
        <div className={cn('col-span-2 flex items-center gap-3 rounded-xl border p-4 md:col-span-1', workersOk ? 'bg-white' : 'border-amber-200 bg-amber-50')}>
          <span className="relative flex h-3 w-3">
            <span className={cn('absolute inline-flex h-full w-full rounded-full opacity-60', workersOk ? 'animate-ping bg-emerald-400' : 'bg-amber-400')} />
            <span className={cn('relative inline-flex h-3 w-3 rounded-full', workersOk ? 'bg-emerald-500' : 'bg-amber-500')} />
          </span>
          <div>
            <p className="text-sm font-semibold">{workersOk ? tx('activity:sendingNormally') : tx('common:needsAttention')}</p>
            <p className="text-xs text-gray-500">{tx('activity:countRecipientsCount2Bots', { count: recipients.filter((r) => r.active).length, count2: bots.filter((b) => b.active).length })}</p>
          </div>
        </div>
        {stats.map((s) => (
          <button key={s.id} onClick={() => { setSection('activity'); deliveries.setTab(deliveries.tab === s.id ? 'all' : s.id) }}
            className={cn('press rounded-xl border bg-white p-4 text-left transition-shadow hover:shadow-sm', section === 'activity' && deliveries.tab === s.id && 'ring-2 ring-primary/30')}>
            <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500"><s.icon className={cn('h-3.5 w-3.5', s.tone)} />{s.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</p>
          </button>
        ))}
      </div>
      {(health?.attention || []).map((m) => (
        <p key={m} className="flex shrink-0 items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{said(m)}</p>
      ))}

      <TableTabs value={section} onChange={(id) => setSection(id as Section)} tabs={[
        { id: 'activity', label: tx('activity:deliveries') }, { id: 'recipients', label: tx('activity:recipients'), count: recipients.length }, { id: 'bots', label: tx('activity:bots'), count: bots.length },
      ]} />

      {section === 'activity' && <Deliveries t={deliveries} recipients={recipients} />}
      {section === 'recipients' && <Recipients recipients={recipients} bots={bots} canManage={canManageRecipients} onEdit={(r) => setRecipientForm(r)} />}
      {section === 'bots' && <Bots bots={bots} recipients={recipients} showSharing={canShareBots} seesEvery={seesEveryBot} onEdit={(b) => setBotForm(b)} />}

      {dialogs}
    </div>
  )
}

const DELIVERY_SORTS: SortDef[] = [
  { id: 'scheduled_date', label: tx('common:date'), kind: 'date' }, { id: 'record', label: tx('common:record') }, { id: 'recipient', label: tx('activity:recipient') },
  { id: 'status', label: tx('common:status') }, { id: 'retry_count', label: tx('activity:retries'), kind: 'number' },
]

function Deliveries({ t, recipients }: { t: TableState; recipients: NotificationRecipient[] }) {
  const { data: types = [] } = useQuery<RecordType[]>({ queryKey: ['record-types'], queryFn: async () => (await api.get('/record-types')).data })
  const f = t.filters
  const day = range(f.when)
  const tabStatus = STATUS_TABS[t.tab]
  const params = {
    page: t.page, page_size: t.pageSize, sort: t.sort, order: t.order, q: t.search || undefined,
    status: tabStatus ?? csv(f.status), record_type_ids: csv(f.record_type), recipient_ids: csv(f.recipient), date_from: day.from, date_to: day.to,
  }
  const { data, isLoading, isFetching, error } = useQuery<{ items: ReminderLog[]; total: number; total_pages: number }>({
    queryKey: ['reminder-logs', params],
    queryFn: async () => (await api.get('/reminders/logs', { params })).data,
    placeholderData: (prev) => prev,
  })
  const fields = useMemo(() => [
    filterField('status', tx('common:status'), 'select', STATUS_CHOICES),
    filterField('record_type', tx('common:recordType'), 'select', types.map((x) => ({ value: String(x.id), label: x.name }))),
    filterField('recipient', tx('activity:recipient'), 'select', recipients.map((r) => ({ value: String(r.id), label: r.display_name }))),
    filterField('when', tx('common:date'), 'date'),
  ], [types, recipients])
  const columns: Column<ReminderLog>[] = [
    { id: 'record', label: tx('common:record'), sort: 'record', locked: true, render: (l) => (
      <TitleCell title={l.record_type_slug
        ? <Link to={`/records/${l.record_type_slug}/${l.record_id}`} className="hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{l.record_name || tx('activity:deletedRecord')}</Link>
        : (l.record_name || tx('activity:deletedRecord'))} sub={l.record_type_name ?? undefined} />) },
    { id: 'status', label: tx('common:status'), sort: 'status', render: (l) => <StatusPill status={l.status} /> },
    { id: 'timing', label: tx('activity:alert'), render: (l) => l.days_before === 0 ? tx('activity:expiresToday') : l.days_before != null ? tx('activity:daysBefore', { count: l.days_before }) : (l.rule_name || dash) },
    { id: 'recipient', label: tx('activity:recipient'), sort: 'recipient', render: (l) => l.recipient_name || <span className="text-gray-400">{tx('activity:removedRecipient')}</span> },
    { id: 'when', label: tx('common:date'), sort: 'scheduled_date', render: (l) => <span className="tabular-nums" title={writeDateTime(new Date(when(l)))}>{fmtWhen(when(l))}</span> },
    { id: 'record_type', label: tx('common:recordType'), render: (l) => l.record_type_name || dash },
    { id: 'retries', label: tx('activity:retries'), sort: 'retry_count', align: 'right', render: (l) => l.retry_count || dash },
    { id: 'error', label: tx('activity:error'), nowrap: false, className: 'max-w-[24rem]', render: (l) => l.error_message ? <span className="line-clamp-2 text-xs text-red-700" title={said(l.error_message)}>{said(l.error_message)}</span> : dash },
  ]
  const filtered = !!t.search || Object.keys(t.filters).length > 0 || t.tab !== 'all'
  return (
    <>
      <TableToolbar state={t} searchPlaceholder={tx('activity:recordRecipientError')} filterFields={fields} sorts={DELIVERY_SORTS} columns={columns}>
        {t.tab !== 'all' && <Button variant="ghost" size="sm" className="text-gray-500" onClick={() => t.setTab('all')}>{t.tab === 'sent' ? tx('activity:showingDeliveredOnlyShowAll') : t.tab === 'pending' ? tx('activity:showingQueuedOnlyShowAll') : tx('activity:showingFailedOnlyShowAll')}</Button>}
      </TableToolbar>
      <DataTable rows={data?.items ?? []} rowKey={(l) => l.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading && !data} fetching={isFetching} error={error ? apiError(error, tx('activity:couldNotLoadDeliveries')) : null}
        empty={<EmptyRows icon={<BellRing className="h-9 w-9" />} title={filtered ? tx('activity:noAlertsMatch') : tx('activity:noAlertsYet')}
          hint={filtered ? tx('activity:tryAnotherStatusOrClearThe') : tx('activity:alertsAppearHereWhenARecord')} />}
        pager={{ page: t.page, pages: data?.total_pages || 1, total: data?.total || 0, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('activity:alerts') }} />
    </>
  )
}

const RECIPIENT_SORTS: SortDef[] = [{ id: 'display_name', label: tx('common:name') }, { id: 'user_name', label: tx('activity:user') }, { id: 'status', label: tx('common:status') }]
const ACTIVE_CHOICES = [{ value: 'active', label: tx('common:active') }, { value: 'paused', label: tx('activity:paused') }]

function Recipients({ recipients, bots, canManage, onEdit }: { recipients: NotificationRecipient[]; bots: TelegramBot[]; canManage: boolean; onEdit: (r: NotificationRecipient) => void }) {
  const qc = useQueryClient()
  const t = useTableState({ key: 'recipients', defaultSort: 'display_name', defaultColumns: ['telegram', 'user', 'bots', 'status'] })
  // Whose test is on its way: only their button shows it, also when several are sent at once.
  const [sending, setSending] = useState<number[]>([])
  const test = useMutation({
    mutationFn: async (id: number) => (await api.post(`/reminders/recipients/${id}/test`)).data,
    onMutate: (id) => setSending((x) => [...x, id]),
    onSettled: (_data, _err, id) => setSending((x) => x.filter((y) => y !== id)),
    onSuccess: (data: any) => (data.success ? toast.success(tx('activity:testMessageDelivered')) : toast.error(said(data.error) || tx('common:testFailed'))),
    onError: (err) => toast.error(apiError(err, tx('common:testFailed'))),
  })
  const remove = useMutation({
    mutationFn: async (id: number) => api.delete(`/reminders/recipients/${id}`),
    ...optimistic<number>(qc, dropFrom((id) => id, 'recipients'), (err) => toast.error(apiError(err, tx('activity:couldNotRemoveRecipient')))),
    onSuccess: () => toast.success(tx('activity:recipientRemoved')),
  })
  const toggle = useMutation({
    mutationFn: async (r: NotificationRecipient) => api.put(`/reminders/recipients/${r.id}`, { active: !r.active }),
    ...optimistic<NotificationRecipient>(qc, [{ key: ['recipients'], update: (old, r) => patchRows(old, [r.id], (x) => ({ ...x, active: !r.active })) }],
      (err) => toast.error(apiError(err, tx('activity:couldNotUpdateRecipient')))),
  })
  const fields = useMemo(() => [
    filterField('status', tx('common:status'), 'select', ACTIVE_CHOICES),
    filterField('bot', tx('activity:bot'), 'select', bots.map((b) => ({ value: String(b.id), label: b.name }))),
    filterField('linked_user', tx('activity:linkedToAUser'), 'boolean'),
  ], [bots])
  const get = (r: NotificationRecipient, slug: string): unknown => ({
    display_name: r.display_name, user_name: r.user_name, status: r.active ? 'active' : 'paused', bot: r.telegram_bot_ids.map(String), linked_user: !!r.user_id,
  } as Record<string, unknown>)[slug]
  const view = clientRows(recipients, t, fields, get, (r) => [r.display_name, r.telegram_username, r.telegram_chat_id, r.user_name, ...(r.telegram_bot_names || [])].join(' '))
  const columns: Column<NotificationRecipient>[] = [
    { id: 'name', label: tx('common:name'), sort: 'display_name', locked: true, render: (r) => (
      <div className="flex items-center gap-2.5"><Avatar name={r.display_name} size="sm" /><TitleCell title={r.display_name} /></div>) },
    { id: 'telegram', label: tx('activity:telegram'), render: (r) => <span className="text-gray-600">{r.telegram_username ? `@${r.telegram_username}` : tx('activity:chatTelegramChatId', { telegram_chat_id: r.telegram_chat_id })}</span> },
    { id: 'chat_id', label: tx('activity:chatID'), render: (r) => <span className="font-mono text-xs">{r.telegram_chat_id}</span> },
    { id: 'user', label: tx('activity:user'), sort: 'user_name', render: (r) => r.user_name || dash },
    { id: 'bots', label: tx('activity:bots'), render: (r) => (r.telegram_bot_names || []).length
      ? <div className="flex gap-1">{r.telegram_bot_names.map((n) => <span key={n} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600"><Bot className="h-3 w-3" />{n}</span>)}</div> : dash },
    { id: 'status', label: tx('common:status'), sort: 'status', render: (r) => <ActivePill active={r.active} /> },
  ]
  return (
    <>
      <TableToolbar state={t} searchPlaceholder={tx('activity:nameUsernameUserBot')} filterFields={fields} sorts={RECIPIENT_SORTS} columns={columns} />
      <DataTable rows={view.rows} rowKey={(r) => r.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        onRowClick={canManage ? onEdit : undefined} rowClassName={(r) => !r.active && 'opacity-60'}
        actions={canManage ? (r) => (
          <div className="flex items-center justify-end gap-1">
            <Button variant="outline" size="sm" className="h-7" loading={sending.includes(r.id)} onClick={() => test.mutate(r.id)}>
              <Send className="h-3 w-3 sm:mr-1" /><span className="max-sm:sr-only">{sending.includes(r.id) ? tx('common:sending') : tx('common:sendTest')}</span>
            </Button>
            <RowMenu items={[
              { label: tx('common:edit'), icon: <Pencil />, onSelect: () => onEdit(r) },
              { label: r.active ? tx('activity:pauseAlerts') : tx('activity:resumeAlerts'), icon: <BellRing />, onSelect: () => toggle.mutate(r) },
              { label: tx('common:remove'), icon: <Trash2 />, danger: true, divider: true, onSelect: () => { if (confirm(tx('activity:removeDisplayName', { display_name: r.display_name }))) remove.mutate(r.id) } },
            ]} />
          </div>
        ) : undefined}
        empty={recipients.length ? <EmptyRows icon={<Send className="h-9 w-9" />} title={tx('activity:noRecipientsMatch')} /> : (
          <EmptyRows icon={<Send className="h-9 w-9" />} title={tx('activity:nobodyReceivesAlertsYet')}
            hint={<><Rich k="activity:messageYourBotInTelegramGet" c={{ a: <a href="https://t.me/userinfobot" target="_blank" rel="noreferrer" className="text-primary hover:underline" /> }} /></>} />
        )}
        pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('activity:recipients2') }} />
    </>
  )
}

const BOT_SORTS: SortDef[] = [{ id: 'name', label: tx('common:name') }, { id: 'status', label: tx('common:status') }, { id: 'recipients', label: tx('activity:recipients'), kind: 'number' }, { id: 'created_at', label: tx('common:added'), kind: 'date' }]

function Bots({ bots, recipients, showSharing, seesEvery, onEdit }: { bots: TelegramBot[]; recipients: NotificationRecipient[]; showSharing: boolean; seesEvery: boolean; onEdit: (b: TelegramBot) => void }) {
  const qc = useQueryClient()
  const t = useTableState({ key: 'bots', defaultSort: 'name', defaultColumns: ['token', 'added_by', 'shared_with', 'recipients', 'status'] })
  const remove = useMutation({
    mutationFn: async (id: number) => api.delete(`/reminders/bots/${id}`),
    ...optimistic<number>(qc, dropFrom((id) => id, 'telegram-bots'), (err) => toast.error(apiError(err, tx('activity:couldNotRemoveBot')))),
    onSuccess: () => { ['recipients', 'record-types'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); toast.success(tx('activity:botRemoved')) },
  })
  const users = (b: TelegramBot) => recipients.filter((r) => r.telegram_bot_ids.includes(b.id)).length
  const fields = useMemo(() => [filterField('status', tx('common:status'), 'select', [{ value: 'active', label: tx('common:active') }, { value: 'off', label: tx('common:off') }])], [])
  const get = (b: TelegramBot, slug: string): unknown => ({ name: b.name, status: b.active ? 'active' : 'off', recipients: users(b), created_at: b.created_at } as Record<string, unknown>)[slug]
  const view = clientRows(bots, t, fields, get, (b) => b.name)
  const columns: Column<TelegramBot>[] = [
    { id: 'name', label: tx('common:name'), sort: 'name', locked: true, render: (b) => (
      <div className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600"><Bot className="h-4 w-4" /></span><TitleCell title={b.name} /></div>) },
    { id: 'token', label: tx('activity:token'), render: (b) => <span className="font-mono text-xs text-gray-500">{b.bot_token ? `••••${b.bot_token.slice(-4)}` : tx('activity:noToken')}</span> },
    { id: 'added_by', label: tx('activity:addedBy'), render: (b) => b.added_by || dash },
    ...(showSharing ? [{ id: 'shared_with', label: tx('activity:sharedWith'), nowrap: false, className: 'max-w-[18rem]',
      render: (b: TelegramBot) => b.shared_with.length ? <span className="line-clamp-2">{b.shared_with.map((p) => p.name).join(', ')}</span> : dash }] : []),
    { id: 'recipients', label: tx('activity:recipients'), sort: 'recipients', align: 'right', render: (b) => users(b) },
    { id: 'status', label: tx('common:status'), sort: 'status', render: (b) => <ActivePill active={b.active} off={tx('common:off')} /> },
    { id: 'created_at', label: tx('common:added'), sort: 'created_at', render: (b) => <span className="tabular-nums">{writeDate(new Date(b.created_at))}</span> },
  ]
  return (
    <>
      <TableToolbar state={t} searchPlaceholder={tx('activity:botName')} filterFields={fields} sorts={BOT_SORTS} columns={columns} />
      <DataTable rows={view.rows} rowKey={(b) => b.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        onRowClick={bots.some((b) => b.can_edit) ? (b) => { if (b.can_edit) onEdit(b) } : undefined} rowClassName={(b) => !b.active && 'opacity-60'}
        actions={bots.some((b) => b.can_edit || b.can_delete) ? (b) => (b.can_edit || b.can_delete) && (
          <RowMenu items={[
            { label: tx('common:edit'), icon: <Pencil />, hidden: !b.can_edit, onSelect: () => onEdit(b) },
            { label: tx('common:remove'), icon: <Trash2 />, danger: true, hidden: !b.can_delete, onSelect: () => { if (confirm(tx('activity:removeBotNameRecipientsAndRecord', { name: b.name }))) remove.mutate(b.id) } },
          ]} />
        ) : undefined}
        empty={bots.length ? <EmptyRows icon={<Bot className="h-9 w-9" />} title={tx('activity:noBotsMatch')} /> : (
          <EmptyRows icon={<Bot className="h-9 w-9" />} title={tx('activity:noBotsYet')}
            hint={<><Rich k={seesEvery ? 'activity:createABotWithBotFatherThen' : 'activity:noBotsForYouYet'} c={{ a: <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="text-primary hover:underline" /> }} /></>} />
        )}
        pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('activity:bots2') }} />
    </>
  )
}

function RecipientDialog({ recipient, bots, onClose }: { recipient: NotificationRecipient | null; bots: TelegramBot[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({
    display_name: recipient?.display_name || '',
    telegram_chat_id: recipient?.telegram_chat_id || '',
    telegram_username: recipient?.telegram_username || '',
    bot_ids: recipient?.telegram_bot_ids || (bots.length === 1 ? [bots[0].id] : []),
    user_id: recipient?.user_id ? String(recipient.user_id) : null as string | null,
    active: recipient?.active ?? true,
  })
  const [error, setError] = useState('')
  const { data: users } = useQuery({ queryKey: ['users-for-recipients'], queryFn: async () => (await api.get('/users')).data })
  const userOptions = ((users?.items || []) as { id: number; name: string; email: string }[]).map((u) => ({
    value: String(u.id), label: u.name, sublabel: u.email, keywords: u.email, leading: <Avatar name={u.name} size="sm" />,
  }))
  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...form, telegram_username: form.telegram_username || null, telegram_bot_ids: form.bot_ids, user_id: form.user_id ? Number(form.user_id) : null }
      return recipient ? api.put(`/reminders/recipients/${recipient.id}`, payload) : api.post('/reminders/recipients', payload)
    },
    onSuccess: () => { ['recipients', 'record-types'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); toast.success(recipient ? tx('activity:recipientSaved') : tx('activity:recipientAdded')); onClose() },
    onError: (err) => setError(apiError(err, tx('activity:couldNotSaveRecipient'))),
  })
  const submit = () => {
    if (!form.display_name.trim() || !form.telegram_chat_id.trim()) return setError(tx('activity:nameAndChatIDAreRequired'))
    if (!form.bot_ids.length) return setError(tx('activity:pickAtLeastOneBot'))
    if (!form.user_id) return setError(tx('activity:chooseWhichUserThisTelegramAccount'))
    setError('')
    save.mutate()
  }
  return (
    <Modal title={recipient ? tx('activity:editRecipient') : tx('activity:addRecipient')} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button><Button loading={save.isPending} onClick={submit}>{save.isPending ? tx('common:saving') : tx('common:save')}</Button></>}>
      <div className="space-y-4">
        {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <div className="space-y-1.5">
          <span className="text-sm font-medium">{tx('activity:user')}</span>
          <Combobox options={userOptions} value={form.user_id} onChange={(v) => {
            const u = (users?.items || []).find((x: { id: number }) => String(x.id) === v)
            setForm((f) => ({ ...f, user_id: v, display_name: f.display_name || u?.name || '' }))
          }} placeholder={tx('activity:whoOwnsThisTelegramAccount')} searchPlaceholder={tx('activity:searchUsers')} />
          <p className="text-xs text-gray-400">{tx('activity:theyGetAlertsOnlyForRecord')}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1"><span className="text-sm font-medium">{tx('common:displayName')}</span><Input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
          <label className="space-y-1"><span className="text-sm font-medium">{tx('activity:telegramChatID')}</span><Input value={form.telegram_chat_id} onChange={(e) => setForm({ ...form, telegram_chat_id: e.target.value })} placeholder="123456789" /></label>
          <label className="space-y-1 sm:col-span-2"><span className="text-sm font-medium"><Rich k="activity:usernameOptional" c={{ s: <span className="font-normal text-gray-400" /> }} /></span><Input value={form.telegram_username} onChange={(e) => setForm({ ...form, telegram_username: e.target.value.replace(/^@/, '') })} placeholder={tx('activity:without')} /></label>
        </div>
        <div className="space-y-1.5">
          <span className="text-sm font-medium">{tx('activity:sendThrough')}</span>
          <div className="flex flex-wrap gap-1.5">
            {bots.map((b) => {
              const on = form.bot_ids.includes(b.id)
              return (
                <button key={b.id} type="button" onClick={() => setForm((f) => ({ ...f, bot_ids: on ? f.bot_ids.filter((x) => x !== b.id) : [...f.bot_ids, b.id] }))}
                  className={cn('inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm', on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-600 hover:bg-gray-50')}>
                  <Bot className="h-3.5 w-3.5" />{b.name}
                </button>
              )
            })}
            {!bots.length && <p className="text-xs text-amber-700">{tx('activity:addABotFirstBotsTab')}</p>}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{tx('activity:receiveAlerts')}</label>
      </div>
    </Modal>
  )
}

function BotDialog({ bot, canShare, onClose }: { bot: TelegramBot | null; canShare: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({ name: bot?.name || '', bot_token: bot?.bot_token || '', active: bot?.active ?? true })
  const [people, setPeople] = useState<number[]>(() => (bot?.shared_with ?? []).map((p) => p.id))
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: async () => {
      const payload = { name: form.name.trim(), bot_token: form.bot_token.trim(), active: form.active, ...(canShare && { shared_with: people }) }
      return bot ? api.put(`/reminders/bots/${bot.id}`, payload) : api.post('/reminders/bots', payload)
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['telegram-bots'] }); toast.success(bot ? tx('activity:botSaved') : tx('activity:botAdded')); onClose() },
    onError: (err) => setError(apiError(err, tx('activity:couldNotSaveBot'))),
  })
  return (
    <Modal title={bot ? tx('activity:editBot') : tx('activity:addTelegramBot')} subtitle={tx('activity:createOneWithBotFatherAndPaste')} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button><Button disabled={!form.name.trim() || !form.bot_token.trim() || save.isPending} loading={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tx('common:saving') : tx('common:save')}</Button></>}>
      <div className="space-y-4">
        {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <label className="block space-y-1"><span className="text-sm font-medium">{tx('common:name')}</span><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tx('activity:eGRenewalsBot')} /></label>
        <label className="block space-y-1"><span className="text-sm font-medium">{tx('activity:token')}</span><Input value={form.bot_token} onChange={(e) => setForm({ ...form, bot_token: e.target.value })} placeholder={tx('activity:n123456789AA')} autoComplete="off" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{tx('common:active')}</label>
        {canShare && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{tx('activity:whoSeesThisBot')}</p>
            <p className="text-xs text-gray-500">{tx('activity:whoSeesThisBotHint')}</p>
            <PeopleChecklist ids={people} onChange={setPeople} known={bot?.shared_with ?? []} />
          </div>
        )}
      </div>
    </Modal>
  )
}
