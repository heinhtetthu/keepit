import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dropFrom, optimistic, patchRows } from '@workspace/core'
import { AlertTriangle, BellPlus, Pencil, Plus, Send, Trash2 } from 'lucide-react'
import { formatDate } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import RowMenu from '@/components/ui/menu'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'
import TypeIcon from '@/components/TypeIcon'
import ReminderMessageEditor from '@/components/ReminderMessageEditor'
import { DataTable, EmptyRows, TableToolbar, clientRows, filterField, useTableState, type Column, type SortDef } from '@/components/data-table'
import { apiError } from '@/lib/seats'
import { useAuthStore } from '@/store/auth'
import { cn } from '@/lib/utils'
import type { RecordType, ReminderRule as BaseRule } from '@/types'
import RuleDialog from './RuleDialog'
import { Toggle, intervalLabel, ruleName, savedIntervalName } from './shared'

type ReminderRule = BaseRule & { updated_at?: string }
const QUICK = [90, 60, 30, 14, 7, 1, 0]
const SORTS: SortDef[] = [
  { id: 'days_before', label: tx('renewals:interval'), kind: 'number' }, { id: 'name', label: tx('common:name') },
  { id: 'active', label: tx('common:status') }, { id: 'updated_at', label: tx('renewals:lastChanged'), kind: 'date' },
]

/** Rules for one record type: a visual track, a quick builder, the rules table, delivery and the shared message. */
export default function RuleBuilder({ recordType, rules }: { recordType: RecordType; rules: ReminderRule[] }) {
  const qc = useQueryClient()
  const { hasPermission, user } = useAuthStore()
  const canCreate = hasPermission('reminder.create')
  const canEdit = hasPermission('reminder.edit')
  const canDelete = hasPermission('reminder.delete')
  const canSeeDelivery = hasPermission('notification.view')
  // Others get only their own bots, so a count would be misleading.
  const seesEveryBot = canSeeDelivery && (canEdit || hasPermission('settings.view'))
  const [dialog, setDialog] = useState<{ rule: ReminderRule | null } | null>(null)
  const [deleting, setDeleting] = useState<ReminderRule | null>(null)
  const t = useTableState({ key: 'reminder-rules', defaultSort: 'days_before', defaultOrder: 'desc', defaultColumns: ['name', 'message', 'active', 'updated_at'] })

  const reminderField = recordType.reminder_field_id ? recordType.fields?.find((f) => f.id === recordType.reminder_field_id)?.name : null
  const existingDays = rules.map((r) => r.days_before)
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['reminder-rules'] }); qc.invalidateQueries({ queryKey: ['renewals-upcoming'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }) }

  const create = useMutation({
    mutationFn: async (days: number) => api.post('/reminders/rules', { record_type_id: recordType.id, name: savedIntervalName(days), days_before: days, active: true }),
    onSuccess: (_r, days) => { invalidate(); toast.success(tx('renewals:reminderAddedIntervalLabel', { intervalLabel: intervalLabel(days).toLowerCase() })) },
    onError: (e) => toast.error(apiError(e, tx('renewals:couldNotAddTheReminder'))),
  })
  const toggle = useMutation({
    mutationFn: async (rule: ReminderRule) => api.put(`/reminders/rules/${rule.id}`, { active: !rule.active }),
    ...optimistic<ReminderRule>(qc, [{ key: ['reminder-rules'], update: (old, rule) => patchRows(old, [rule.id], (r) => ({ ...r, active: !rule.active })) }],
      (e) => toast.error(apiError(e, tx('renewals:couldNotUpdateTheReminder')))),
    onSuccess: invalidate,
  })
  const remove = useMutation({
    mutationFn: async (id: number) => api.delete(`/reminders/rules/${id}`),
    ...optimistic<number>(qc, dropFrom((id) => id, 'reminder-rules'), (e) => toast.error(apiError(e, tx('renewals:couldNotDeleteTheReminder')))),
    onSuccess: () => { invalidate(); toast.success(tx('renewals:reminderDeleted')) },
  })

  const fields = useMemo(() => [
    filterField('status', tx('common:status'), 'select', [tx('common:active'), tx('renewals:paused')]),
    filterField('custom', tx('renewals:hasItsOwnMessage'), 'boolean'),
    filterField('days_before', tx('renewals:daysBefore'), 'integer'),
  ], [])
  const get = (r: ReminderRule, slug: string): unknown =>
    slug === 'status' ? (r.active ? tx('common:active') : tx('renewals:paused')) : slug === 'custom' ? !!r.template : (r as unknown as Record<string, unknown>)[slug]
  const result = clientRows(rules, t, fields, get, (r) => `${r.name} ${intervalLabel(r.days_before)}`)

  const columns: Column<ReminderRule>[] = [
    { id: 'interval', label: tx('renewals:when'), sort: 'days_before', locked: true, render: (r) => (
      <div className="flex items-center gap-2">
        <span className={cn('flex h-8 min-w-[2.5rem] items-center justify-center rounded-lg px-1.5 text-sm font-semibold tabular-nums', r.active ? 'bg-primary/10 text-primary' : 'bg-gray-100 text-gray-400')}>
          {tx('common:daysShort', { days: r.days_before })}
        </span>
        <span className={cn('text-sm', r.active ? 'text-gray-900' : 'text-gray-400')}>{intervalLabel(r.days_before)}</span>
      </div>
    ) },
    { id: 'name', label: tx('common:name'), sort: 'name', render: (r) => <span className="text-gray-600">{ruleName(r)}</span> },
    { id: 'message', label: tx('renewals:message'), render: (r) => r.template
      ? <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">{tx('renewals:custom')}</span>
      : <span className="text-xs text-gray-500">{tx('renewals:sharedMessage')}</span> },
    { id: 'active', label: tx('common:active'), sort: 'active', render: (r) => (
      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <Toggle checked={r.active} disabled={!canEdit || toggle.isPending} onChange={() => toggle.mutate(r)} label={r.active ? tx('renewals:pauseReminder') : tx('renewals:resumeReminder')} />
        <span className={cn('text-xs', r.active ? 'text-gray-700' : 'text-gray-400')}>{r.active ? tx('common:on') : tx('renewals:paused')}</span>
      </div>
    ) },
    { id: 'updated_at', label: tx('renewals:lastChanged'), sort: 'updated_at', render: (r) => <span className="tabular-nums text-gray-500">{formatDate(r.updated_at ?? null)}</span> },
  ]

  const { data: recipients } = useQuery<{ id: number; active: boolean }[]>({
    queryKey: ['reminder-recipients', user?.id], queryFn: async () => (await api.get('/reminders/recipients')).data, enabled: canSeeDelivery, retry: false,
  })
  const { data: bots } = useQuery<{ id: number; name: string; active: boolean }[]>({
    queryKey: ['reminder-bots', user?.id], queryFn: async () => (await api.get('/reminders/bots')).data, enabled: canSeeDelivery, retry: false,
  })
  const pinnedBot = recordType.telegram_bot_id ? bots?.find((b) => b.id === recordType.telegram_bot_id) : null
  const activeBots = bots?.filter((b) => b.active).length ?? 0

  return (
    <div className="min-w-0 space-y-4 animate-page-in">
      {/* Type header */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><TypeIcon icon={recordType.icon} className="h-5 w-5 text-gray-600" /></span>
        <div className="min-w-0 flex-1 max-sm:basis-[70%]">
          <h2 className="truncate text-base font-semibold text-gray-900">{recordType.name}</h2>
          <p className="truncate text-xs text-gray-500">
            {reminderField ? <><Rich k="renewals:countsDownToReminderField" v={{ reminderField }} c={{ s: <span className="font-medium text-gray-700" /> }} /></> : tx('renewals:noRenewalExpiryFieldYet')}
            {recordType.renew_before_days ? <>{' '}{tx('renewals:autoRenewsRenewBeforeDaysDays', { renew_before_days: recordType.renew_before_days })}</> : null}
          </p>
        </div>
        <Link to={`/records/${recordType.slug}`} className="text-xs font-medium text-primary hover:underline">{tx('renewals:viewRecords')}</Link>
        {canCreate && reminderField && <Button size="sm" onClick={() => setDialog({ rule: null })}><Plus className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('renewals:newReminder')}</span></Button>}
      </div>

      {!reminderField ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 animate-pop-in">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">{tx('renewals:pickARenewalOrExpiryDate')}</p>
            <p className="mt-0.5 text-amber-800">{tx('renewals:remindersCountDownToADate', { name: recordType.name })}</p>
            {hasPermission('record_type.view') && <Link to="/record-types" className="mt-2 inline-block font-medium underline">{tx('renewals:openRecordTypes')}</Link>}
          </div>
        </div>
      ) : (
        <>
          {/* Visual track: when each reminder fires before the due date */}
          <RuleTrack rules={rules} onPick={canEdit ? (r) => setDialog({ rule: r }) : undefined} />

          {canCreate && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-gray-500">{tx('renewals:quickAdd')}</span>
              {QUICK.filter((d) => !existingDays.includes(d)).map((d) => (
                <button key={d} type="button" disabled={create.isPending} onClick={() => create.mutate(d)}
                  className="press inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-xs text-gray-600 hover:border-primary hover:bg-primary/5 hover:text-primary disabled:opacity-50">
                  <Plus className="h-3 w-3" />{d === 0 ? tx('renewals:onTheDay') : tx('renewals:dateDays', { date: d })}
                </button>
              ))}
            </div>
          )}

          <TableToolbar state={t} searchPlaceholder={tx('renewals:searchReminders')} filterFields={fields} sorts={SORTS} columns={columns} />
          <DataTable rows={result.rows} rowKey={(r) => r.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
            onRowClick={canEdit ? (r) => setDialog({ rule: r }) : undefined} rowClassName={(r) => !r.active && 'opacity-70'}
            actions={(r) => (
              <RowMenu items={[
                { label: tx('common:edit'), icon: <Pencil />, onSelect: () => setDialog({ rule: r }), hidden: !canEdit },
                { label: r.active ? tx('renewals:pause') : tx('renewals:resume'), icon: <Send />, onSelect: () => toggle.mutate(r), hidden: !canEdit },
                { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, onSelect: () => setDeleting(r), hidden: !canDelete },
              ]} />
            )}
            empty={<EmptyRows icon={<BellPlus className="h-9 w-9" />}
              title={rules.length ? tx('renewals:noRemindersMatch') : tx('renewals:noRemindersYet')}
              hint={rules.length ? tx('renewals:clearTheSearchOrFilters') : canCreate ? tx('renewals:useQuickAddAboveForExample') : tx('renewals:askAnAdminToAddReminders')} />}
            pager={{ page: t.page, pages: result.pages, total: result.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('renewals:reminders') }} />

          {/* Delivery */}
          <div className="grid gap-3 sm:grid-cols-3">
            <Fact label={tx('renewals:channel')} value="Telegram" sub={pinnedBot ? tx('renewals:throughNameOnly', { name: pinnedBot.name }) : seesEveryBot ? tx('renewals:countActiveBots', { count: activeBots }) : tx('renewals:botSettingsInNotifications')} />
            <Fact label={tx('renewals:recipients')} value={canSeeDelivery ? String(recipients?.filter((r) => r.active).length ?? '-') : tx('renewals:setByAdmins')}
              sub={tx('renewals:activeRecipientsWhoseUsersCanSee', { name: recordType.name })} warn={canSeeDelivery && recipients !== undefined && !recipients.some((r) => r.active)} />
            <Fact label={tx('common:autoRenew')} value={tx('renewals:skipsReminders')} sub={tx('renewals:recordsThatWillRenewThemselvesGet')} />
          </div>
          {canSeeDelivery && <p className="-mt-1 text-xs text-gray-500"><Rich k="renewals:manageRecipientsAndBotsInNotifications" c={{ a: <Link to="/notifications" className="font-medium text-primary hover:underline" /> }} /></p>}
        </>
      )}

      <ReminderMessageEditor key={recordType.id} recordType={recordType} />

      {dialog && <RuleDialog recordType={recordType} rule={dialog.rule} existingDays={existingDays} onClose={() => setDialog(null)} onSaved={invalidate} />}
      {deleting && (
        <Modal size="sm" title={tx('renewals:deleteReminder')} onClose={() => setDeleting(null)} footer={<>
          <Button variant="outline" onClick={() => setDeleting(null)}>{tx('common:cancel')}</Button>
          <Button variant="destructive" loading={remove.isPending} onClick={() => remove.mutate(deleting.id)}>{remove.isPending ? tx('renewals:deleting') : tx('common:delete')}</Button>
        </>}>
          <p className="text-sm text-gray-600">{tx('renewals:deleteTheIntervalLabelReminderForName', { intervalLabel: intervalLabel(deleting.days_before).toLowerCase(), name: recordType.name })}</p>
        </Modal>
      )}
    </div>
  )
}

function Fact({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={cn('rounded-xl border bg-white px-4 py-3', warn && 'border-amber-200 bg-amber-50')}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={cn('mt-0.5 text-sm font-semibold', warn ? 'text-amber-800' : 'text-gray-900')}>{value}</p>
      <p className={cn('text-xs', warn ? 'text-amber-700' : 'text-gray-500')}>{warn ? tx('renewals:noActiveRecipientsNothingWillBe') : sub}</p>
    </div>
  )
}

/** Horizontal countdown from the earliest reminder to the due date. */
function RuleTrack({ rules, onPick }: { rules: ReminderRule[]; onPick?: (r: ReminderRule) => void }) {
  const max = Math.max(30, ...rules.map((r) => r.days_before))
  // Square-root scale so 1, 3 and 7 days do not pile up next to the due date.
  const pos = (d: number) => Math.min(94, 100 - (Math.sqrt(d) / Math.sqrt(max)) * 100)
  const sorted = [...rules].sort((a, b) => b.days_before - a.days_before)
  return (
    <div className="rounded-xl border bg-white px-4 pb-3 pt-4 sm:px-6">
      <div className="relative mx-2 h-12">
        <div className="absolute left-0 right-0 top-4 h-1 rounded-full bg-gradient-to-r from-gray-100 via-amber-100 to-red-200" />
        {sorted.map((r) => (
          <button key={r.id} type="button" disabled={!onPick} onClick={() => onPick?.(r)} title={`${intervalLabel(r.days_before)}${r.active ? '' : ` (${tx('renewals:paused')})`}`}
            style={{ left: `${pos(r.days_before)}%` }}
            className="group absolute top-0 -translate-x-1/2 animate-pop-in text-center disabled:cursor-default">
            <span className={cn('mx-auto mt-2.5 block h-4 w-4 rounded-full border-2 transition-transform group-hover:scale-125 group-disabled:group-hover:scale-100',
              r.active ? 'border-primary bg-primary shadow-[0_0_0_3px_hsl(var(--primary)/0.15)]' : 'border-gray-300 bg-white')} />
            <span className={cn('mt-1 block whitespace-nowrap text-[11px] font-medium tabular-nums', r.days_before === 0 && 'max-sm:sr-only', r.active ? 'text-gray-700' : 'text-gray-400')}>{r.days_before === 0 ? tx('renewals:day') : tx('common:daysShort', { days: r.days_before })}</span>
          </button>
        ))}
        <span className="absolute right-0 top-0 translate-x-1/2 whitespace-nowrap text-center">
          <span className="mx-auto mt-2 block h-5 w-1 rounded bg-red-400" />
          <span className="mt-0.5 block text-[11px] font-semibold text-red-600">{tx('renewals:dueMark')}</span>
        </span>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        {rules.length === 0 ? tx('renewals:noRemindersYetAddOneBelow', { count: rules.length }) : tx('renewals:activeOfCountReminders', { count: rules.length, active: rules.filter((r) => r.active).length })}
      </p>
    </div>
  )
}
