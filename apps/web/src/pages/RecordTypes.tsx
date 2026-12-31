import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Settings2, Trash2, X, Plus, CalendarClock, ChevronUp, ChevronDown, Bot, Pencil, TriangleAlert } from 'lucide-react'
import { errorMessage, optimistic, patchRows } from '@workspace/core'
import api from '@/lib/api'
import TypeIcon from '../components/TypeIcon'
import IconPicker from '../components/IconPicker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useAuthStore } from '../store/auth'
import Switch from '@/components/ui/switch'
import { canBulkAdd, seatFields } from '@/lib/seats'
import { cn } from '@/lib/utils'
import { toast } from '@/components/ui/toaster'
import { useViewMode, ViewSwitcher } from '../components/ViewSwitcher'
import { TablePager } from '../components/table_shell'
import { DataTable, EmptyRows, TableToolbar, clientRows, filterField, useTableState, type Column, type SortDef } from '@/components/data-table'
import type { RecordType, RecordField, TelegramBot } from '../types'

/* Class for a record-type name that opens its records when permitted */
const nameLinkCls = (can: boolean) =>
  cn('text-left font-medium truncate max-w-[200px] min-w-0', can ? 'text-primary hover:underline cursor-pointer' : 'text-gray-700 cursor-default')

interface FieldDraft {
  name: string
  field_type: string
  required: boolean
  options: string
  help_text: string
}

const FIELD_TYPES = [
  { value: 'text', label: tx('types:text') },
  { value: 'secret', label: tx('types:protectedTextEncryptedMaskedExcludedFrom') },
  { value: 'long_text', label: tx('types:longText') },
  { value: 'integer', label: tx('types:integer') },
  { value: 'decimal', label: tx('types:decimal') },
  { value: 'currency', label: tx('common:currency') },
  { value: 'percentage', label: tx('types:percentage') },
  { value: 'date', label: tx('common:date') },
  { value: 'datetime', label: tx('types:dateTime') },
  { value: 'boolean', label: tx('types:booleanYesNo') },
  { value: 'email', label: tx('common:email') },
  { value: 'phone', label: tx('types:phone') },
  { value: 'url', label: tx('types:url') },
  { value: 'select', label: tx('types:dropdownSelectOne') },
  { value: 'multi_select', label: tx('types:multiSelect') },
  { value: 'employee', label: tx('types:employeeOrSharedAccount') },
  { value: 'business_unit', label: tx('types:businessUnitFromBUList') },
]

const emptyField = (): FieldDraft => ({ name: '', field_type: 'text', required: false, options: '', help_text: '' })

const draftToPayload = (draft: FieldDraft, order: number) => ({
  name: draft.name.trim(),
  field_type: draft.field_type,
  required: draft.required,
  show_in_list: true,
  show_in_details: true,
  show_in_reports: true,
  display_order: order,
  help_text: draft.help_text.trim() || null,
  options:
    draft.field_type === 'select' || draft.field_type === 'multi_select'
      ? draft.options
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
          .map((o, i) => ({ value: o, label: o, display_order: i }))
      : [],
})

const TYPE_LABELS: Record<string, string> = Object.fromEntries(FIELD_TYPES.map((t) => [t.value, t.label]))

/* ---------------- Field Manager Modal ---------------- */

interface FieldManagerProps {
  recordType: RecordType
  onClose: () => void
  onAddField: (typeId: number, payload: unknown) => void
  onDeleteField: (field: RecordField) => void
  onEditField: (field: RecordField, payload: unknown) => void
  onSetReminder: (typeId: number, fieldId: number | null) => void
  onSetOwnership: (typeId: number, value: boolean) => void
  onSetBulkAdd: (typeId: number, value: boolean) => void
  onReorder: (typeId: number, orderedIds: number[]) => void
  onAddOption: (fieldId: number, value: string) => void
  onDeleteOption: (fieldId: number, optionId: number) => void
  onSetBot: (typeId: number, botId: number | null) => void
  busy: boolean
}

function FieldManagerModal({ recordType, onClose, onAddField, onDeleteField, onEditField, onSetReminder, onSetOwnership, onSetBulkAdd, onReorder, onAddOption, onDeleteOption, onSetBot, busy }: FieldManagerProps) {
  const { hasPermission } = useAuthStore()
  const canEditType = hasPermission('record_type.edit')
  const canViewBots = hasPermission('notification.view')
  const canCreateField = hasPermission('field.create')
  const canEditField = hasPermission('field.edit')
  const canDeleteField = hasPermission('field.delete')
  const [draft, setDraft] = useState<FieldDraft>(emptyField())
  const [error, setError] = useState('')
  const [editingField, setEditingField] = useState<RecordField | null>(null)
  const fields = [...(recordType.fields || [])].sort((a, b) => a.display_order - b.display_order)
  const dateFields = fields.filter((f) => f.field_type === 'date' || f.field_type === 'datetime')
  const needsOptions = draft.field_type === 'select' || draft.field_type === 'multi_select'

  const { data: bots } = useQuery<TelegramBot[]>({
    queryKey: ['telegram-bots'],
    queryFn: async () => (await api.get('/reminders/bots')).data,
    enabled: canViewBots,
  })

  const submitField = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.name.trim()) return
    onAddField(recordType.id, draftToPayload(draft, fields.length))
    setDraft(emptyField())
  }

  const moveField = (index: number, dir: -1 | 1) => {
    const target = index + dir
    if (target < 0 || target >= fields.length) return
    const ordered = [...fields]
    const [moved] = ordered.splice(index, 1)
    ordered.splice(target, 0, moved)
    try {
      onReorder(recordType.id, ordered.map((f) => f.id))
    } catch (e) {
      setError(tx('types:failedToReorderFields'))
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white rounded-lg shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <div>
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <TypeIcon icon={recordType.icon} className="h-5 w-5 text-gray-400" />
              {tx('types:manageFields')}
            </h2>
            <p className="text-sm text-gray-500">{recordType.name}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600" aria-label={tx('common:close')}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {error && <div className="p-3 rounded-md bg-red-50 text-red-700 text-sm">{error}</div>}

          {/* Reminder field */}
          {canEditType && (
          <div>
            <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1.5">
              <CalendarClock className="h-4 w-4 text-gray-400" />
              {tx('types:renewalExpiryFieldUsedForReminders')}
            </label>
            <Select
              className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={recordType.reminder_field_id ?? ''}
              onChange={(e) => onSetReminder(recordType.id, e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">{tx('common:none')}</option>
              {dateFields.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </Select>
            {dateFields.length === 0 && (
              <p className="text-xs text-gray-400 mt-1">{tx('types:addADateFieldBelowTo')}</p>
            )}
          </div>
          )}
          {canEditType && !!recordType.reminder_field_id && <RenewEarlySetting recordType={recordType} />}

          {/* Telegram recipients are resolved from the users' record-type access - nothing to configure here. */}

          {/* Ownership tracking (opt-in) */}
          {canEditType && (
          <div>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-1.5 text-sm font-medium text-gray-700">
                {tx('types:ownershipTrackingReassignHistory')}
              </span>
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={!!recordType.track_ownership}
                disabled={busy}
                onChange={(e) => onSetOwnership(recordType.id, e.target.checked)}
              />
            </label>
            <p className="text-xs text-gray-400 mt-1">
              {recordType.track_ownership ? tx('types:recordsOfThisTypeHaveA') : tx('types:enableForAssetTypeRecordsE')}
            </p>
          </div>
          )}

          {/* Bulk add (opt-in, needs someone to pair each record with) */}
          {canEditType && (
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-gray-700">{tx('types:bulkAddSeveralRecordsAtOnce')}</span>
              <Switch checked={canBulkAdd(recordType)} disabled={!seatFields(recordType).assignee} label={tx('types:bulkAdd')} onChange={(on) => onSetBulkAdd(recordType.id, on)} />
            </div>
            <p className="text-xs text-gray-400 mt-1">
              {seatFields(recordType).assignee ? tx('types:whenOnAddingARecordAsks') : tx('types:addAnEmployeeFieldBelowTo')}
            </p>
          </div>
          )}

          {/* Reminder bot for this record type */}
          {canEditType && canViewBots && (
          <div>
            <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1.5">
              <Bot className="h-4 w-4 text-gray-400" />
              {tx('types:reminderBotForThisType')}
            </label>
            <Select
              className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={recordType.telegram_bot_id ?? ''}
              onChange={(e) => onSetBot(recordType.id, e.target.value ? Number(e.target.value) : null)}
              disabled={busy}
            >
              <option value="">{tx('types:eachRecipientsOwnBot')}</option>
              {(bots || []).map((b) => (
                <option key={b.id} value={b.id}>{b.active ? b.name : tx('common:nameInactive', { name: b.name })}</option>
              ))}
            </Select>
            <p className="text-xs text-gray-400 mt-1">
              {recordType.telegram_bot_id ? tx('types:remindersForThisTypeAreSent') : tx('types:remindersAreSentWithTheBot')}
            </p>
          </div>
          )}

          {/* Existing fields (reorderable) */}
          <div>
            <h3 className="text-sm font-medium text-gray-700 mb-2">
              {canEditField ? <Rich k="types:fieldsCountDragOrderWithArrows" v={{ count: fields.length }} c={{ s: <span className="text-gray-400 font-normal" /> }} /> : <Rich k="types:fieldsCount" v={{ count: fields.length }} c={{ s: <span className="text-gray-400 font-normal" /> }} />}
            </h3>
            {fields.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 text-center border border-dashed rounded-md">{tx('types:noFieldsYet')}</p>
            ) : (
              <div className="border rounded-md divide-y">
                {fields.map((f, i) => (
                  <div key={f.id}>
                    <div className="flex items-center gap-2 px-3 py-2.5 hover:bg-gray-50">
                      {/* reorder controls */}
                      {canEditField && (
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <button
                          className="p-0.5 text-gray-300 hover:text-gray-700 disabled:invisible"
                          disabled={busy}
                          aria-label={tx('types:moveNameUp', { name: f.name })}
                          onClick={() => moveField(i, -1)}
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className="p-0.5 text-gray-300 hover:text-gray-700 disabled:invisible"
                          disabled={busy}
                          aria-label={tx('types:moveNameDown', { name: f.name })}
                          onClick={() => moveField(i, 1)}
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      )}
                      {canEditField && <span className="text-xs text-gray-400 w-5 shrink-0">{i + 1}</span>}
                      <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-800">{f.name}</span>
                        {f.required && <span className="text-red-500 ml-0.5">*</span>}
                      </div>
                      <span className="text-xs text-gray-500 whitespace-nowrap">{TYPE_LABELS[f.field_type] || f.field_type}</span>
                      {recordType.reminder_field_id === f.id && (
                        <Badge variant="warning" className="shrink-0">{tx('types:reminder')}</Badge>
                      )}
                      {canEditField && (
                      <button
                        className="p-1 rounded text-gray-300 hover:text-primary hover:bg-primary/5 shrink-0"
                        disabled={busy}
                        title={tx('types:editName', { name: f.name })}
                        aria-label={tx('common:editName', { name: f.name })}
                        onClick={() => setEditingField(f)}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      )}
                      {canDeleteField && (
                      <button
                        className="p-1 rounded text-gray-300 hover:text-red-600 hover:bg-red-50 shrink-0 disabled:opacity-30"
                        disabled={busy}
                        title={tx('types:deleteName', { name: f.name })}
                        aria-label={tx('common:deleteName', { name: f.name })}
                        onClick={() => {
                          if (confirm(tx('types:deleteFieldNameValuesStoredFor', { name: f.name }))) {
                            onDeleteField(f)
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      )}
                    </div>
                    {(f.field_type === 'select' || f.field_type === 'multi_select') && (
                      <div className="px-3 pb-2.5 pl-12 bg-gray-50/50 border-t border-dashed">
                        <div className="pt-2 pb-1 flex items-center justify-between">
                          <span className="text-xs font-medium text-gray-500">
                            {tx('types:dropdownOptionsCount', { count: (f.options || []).length })}
                          </span>
                          {canEditField && (
                            <OptionAddForm busy={busy} onAdd={(value) => onAddOption(f.id, value)} />
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {(f.options || []).map((opt) => (
                            <div key={opt.id} className="flex items-center justify-between gap-2 rounded border bg-white px-2.5 py-1.5">
                              <span className="text-xs text-gray-700">{opt.label}</span>
                              {canDeleteField && (
                              <button
                                className="p-0.5 rounded text-gray-300 hover:text-red-600 disabled:opacity-30"
                                disabled={busy}
                                title={tx('types:removeLabel', { label: opt.label })}
                                onClick={() => onDeleteOption(f.id, opt.id)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                              )}
                            </div>
                          ))}
                          {(!f.options || f.options.length === 0) && canEditField && (
                            <p className="text-xs text-gray-400">{tx('types:noOptionsYetAddTheChoices')}</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Edit an existing field */}
          {editingField && canEditField && (
            <EditFieldModal
              field={editingField}
              onClose={() => setEditingField(null)}
              onSave={(payload) => { onEditField(editingField, payload); setEditingField(null) }}
              busy={busy}
            />
          )}

          {/* Add field */}
          {canCreateField && (
          <div className="border rounded-md p-4 bg-gray-50 space-y-3">
            <h3 className="text-sm font-medium text-gray-700">{tx('types:addAField')}</h3>
            <form onSubmit={submitField} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-500">{tx('types:fieldName')}</label>
                  <Input
                    className="h-9"
                    placeholder={tx('types:eGAccountManager')}
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-500">{tx('common:type')}</label>
                  <Select
                    className="h-9"
                    value={draft.field_type}
                    onChange={(e) => setDraft({ ...draft, field_type: e.target.value })}
                  >
                    {FIELD_TYPES.map((ft) => (
                      <option key={ft.value} value={ft.value}>{ft.label}</option>
                    ))}
                  </Select>
                </div>
              </div>
              {needsOptions && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-500">{tx('types:dropdownOptionsCommaSeparated')}</label>
                  <Input
                    className="h-9"
                    placeholder={tx('types:eGActivePendingClosed')}
                    value={draft.options}
                    onChange={(e) => setDraft({ ...draft, options: e.target.value })}
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={draft.required}
                    onChange={(e) => setDraft({ ...draft, required: e.target.checked })}
                  />
                  {tx('types:required')}
                </label>
                <Button type="submit" size="sm" className="h-9" disabled={busy || !draft.name.trim()}>
                  <Plus className="h-4 w-4 mr-1" />
                  {tx('common:addField')}
                </Button>
              </div>
            </form>
            <p className="text-xs text-gray-400">{tx('types:changesApplyImmediatelyNoMigrationsExisting')}</p>
          </div>
          )}
        </div>

        <div className="flex justify-end px-6 py-4 border-t">
          <Button variant="outline" onClick={onClose}>{tx('common:done')}</Button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Page ---------------- */

const TYPE_SORTS: SortDef[] = [
  { id: 'name', label: tx('common:name') }, { id: 'description', label: tx('common:description') }, { id: 'fields', label: tx('types:fields'), kind: 'number' },
  { id: 'reminders', label: tx('types:reminders') }, { id: 'status', label: tx('common:status') },
]
/* Column picker choices for the details view (cells are built inside the page). */
const TYPE_COLUMNS = [
  { id: 'name', label: tx('common:type'), locked: true }, { id: 'description', label: tx('common:description') }, { id: 'fields', label: tx('types:fields') },
  { id: 'reminders', label: tx('types:reminders') }, { id: 'bot', label: tx('types:reminderBot') }, { id: 'ownership', label: tx('types:ownership') }, { id: 'status', label: tx('common:status') },
]

export default function RecordTypes() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { hasPermission } = useAuthStore()

  const canCreateType = hasPermission('record_type.create')
  const canEditType = hasPermission('record_type.edit')
  const canCreateField = hasPermission('field.create')
  const canEditField = hasPermission('field.edit')
  const canDeleteField = hasPermission('field.delete')
  const canManageFields = canEditType || canCreateField || canEditField || canDeleteField
  const canDeleteType = hasPermission('record_type.delete')
  const canViewRecords = hasPermission('record.view')
  const canViewBots = hasPermission('notification.view')
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState({ name: '', description: '', icon: '', telegram_bot_id: '' })
  const [fieldDrafts, setFieldDrafts] = useState<FieldDraft[]>([emptyField()])
  const [formError, setFormError] = useState('')
  const [managing, setManaging] = useState<RecordType | null>(null)
  const [editingType, setEditingType] = useState<RecordType | null>(null)
  const [deletingType, setDeletingType] = useState<RecordType | null>(null)
  const [viewMode, setViewMode] = useViewMode('record-types')
  const t = useTableState({ key: 'record-types', defaultSort: 'name', defaultColumns: ['description', 'fields', 'reminders', 'status'] })
  const changeViewMode = (m: typeof viewMode) => { setViewMode(m); t.setPage(1) }

  const { data: recordTypes, isLoading, error } = useQuery<RecordType[]>({
    queryKey: ['record-types'],
    queryFn: async () => (await api.get('/record-types')).data,
    retry: 1,
  })

  const { data: bots } = useQuery<TelegramBot[]>({
    queryKey: ['telegram-bots'],
    queryFn: async () => (await api.get('/reminders/bots')).data,
    enabled: canViewBots,
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['record-types'] })

  // Switches, order and deletions show at once and go back if the server refuses.
  const instant = <V,>(typeId: (v: V) => number, change: (rt: RecordType, v: V) => RecordType) => optimistic<V>(queryClient,
    [{ key: ['record-types'], update: (old, v) => patchRows(old, [typeId(v)], (rt) => change(rt, v)) }], (e) => toast.error(errorMessage(e)))

  const createMutation = useMutation({
    mutationFn: async (payload: unknown) => api.post('/record-types', payload),
    onSuccess: () => {
      invalidate()
      setShowCreate(false)
      setForm({ name: '', description: '', icon: '', telegram_bot_id: '' })
      setFieldDrafts([emptyField()])
      setFormError('')
    },
    onError: (err: any) => setFormError(err.response?.data?.error?.message || tx('types:failedToCreateRecordType')),
  })

  const addFieldMutation = useMutation({
    mutationFn: async (arg: { typeId: number; payload: unknown }) =>
      api.post(`/record-types/${arg.typeId}/fields`, arg.payload),
    onSuccess: invalidate,
    onError: (err: any) => alert(err.response?.data?.error?.message || tx('types:failedToAddField')),
  })

  const editFieldMutation = useMutation({
    mutationFn: async (arg: { fieldId: number; payload: unknown }) =>
      api.put(`/record-types/fields/${arg.fieldId}`, arg.payload),
    onSuccess: invalidate,
    onError: (err: any) => alert(err.response?.data?.error?.message || tx('types:failedToUpdateField')),
  })

  const deleteFieldMutation = useMutation({
    mutationFn: async (field: RecordField) => api.delete(`/record-types/fields/${field.id}`),
    ...optimistic<RecordField>(queryClient, [{ key: ['record-types'], update: (old, f) => (Array.isArray(old)
      ? old.map((rt: RecordType) => ({ ...rt, fields: rt.fields?.filter((x) => x.id !== f.id) })) : old) }], (e) => toast.error(errorMessage(e))),
  })

const setReminderMutation = useMutation({
        mutationFn: async (arg: { typeId: number; fieldId: number | null }) =>
          api.put(`/record-types/${arg.typeId}`, { reminder_field_id: arg.fieldId }),
        ...instant<{ typeId: number; fieldId: number | null }>((v) => v.typeId, (rt, v) => ({ ...rt, reminder_field_id: v.fieldId })),
      })

  const setOwnershipMutation = useMutation({
    mutationFn: async (arg: { typeId: number; value: boolean }) =>
      api.put(`/record-types/${arg.typeId}`, { track_ownership: arg.value }),
    ...instant<{ typeId: number; value: boolean }>((v) => v.typeId, (rt, v) => ({ ...rt, track_ownership: v.value })),
  })

  const setBulkAddMutation = useMutation({
    mutationFn: async (arg: { typeId: number; value: boolean }) => api.put(`/record-types/${arg.typeId}`, { bulk_add: arg.value }),
    ...instant<{ typeId: number; value: boolean }>((v) => v.typeId, (rt, v) => ({ ...rt, bulk_add: v.value })),
  })

  const reorderMutation = useMutation({
    mutationFn: async (arg: { typeId: number; ids: number[] }) =>
      api.put(`/record-types/${arg.typeId}/fields/reorder`, { field_ids: arg.ids }),
    ...instant<{ typeId: number; ids: number[] }>((v) => v.typeId, (rt, v) => ({ ...rt, fields: [...(rt.fields ?? [])].sort((a, b) => v.ids.indexOf(a.id) - v.ids.indexOf(b.id)) })),
  })

  const addOptionMutation = useMutation({
    mutationFn: async (arg: { fieldId: number; value: string; label?: string }) =>
      api.post(`/record-types/fields/${arg.fieldId}/options`, { value: arg.value, label: arg.label || arg.value }),
    onSuccess: invalidate,
    onError: (err: any) => alert(err.response?.data?.error?.message || tx('types:failedToAddOption')),
  })

  const deleteOptionMutation = useMutation({
    mutationFn: async (arg: { fieldId: number; optionId: number }) =>
      api.delete(`/record-types/fields/${arg.fieldId}/options/${arg.optionId}`),
    onSuccess: invalidate,
    onError: (err: any) => alert(err.response?.data?.error?.message || tx('types:failedToRemoveOption')),
  })

  const setBotMutation = useMutation({
    mutationFn: async (arg: { typeId: number; botId: number | null }) =>
      api.put(`/record-types/${arg.typeId}`, { telegram_bot_id: arg.botId }),
    onSuccess: invalidate,
    onError: (err: any) => alert(err.response?.data?.error?.message || tx('types:failedToSetReminderBot')),
  })

  const deleteTypeMutation = useMutation({
    mutationFn: async (typeId: number) => api.delete(`/record-types/${typeId}`),
    onSuccess: () => {
      invalidate()
      setDeletingType(null)
    },
    onError: (err: any) => alert(err.response?.data?.error?.message || tx('types:failedToDeleteRecordType')),
  })

  const editTypeMutation = useMutation({
    mutationFn: async (arg: { typeId: number; payload: unknown }) =>
      api.put(`/record-types/${arg.typeId}`, arg.payload),
    onSuccess: () => {
      invalidate()
      setEditingType(null)
      setFormError('')
    },
    onError: (err: any) => setFormError(err.response?.data?.error?.message || tx('types:failedToUpdateRecordType')),
  })

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    const named = fieldDrafts.filter((f) => f.name.trim())
    if (named.length === 0) {
      setFormError(tx('types:addAtLeastOneField'))
      return
    }
    createMutation.mutate({
      name: form.name.trim(),
      description: form.description || null,
      icon: form.icon || null,
      telegram_bot_id: form.telegram_bot_id ? Number(form.telegram_bot_id) : null,
      fields: named.map((draft, idx) => draftToPayload(draft, idx)),
    })
  }

  const busy = addFieldMutation.isPending || deleteFieldMutation.isPending || setReminderMutation.isPending || reorderMutation.isPending

  const allTypes = recordTypes || []
  const botName = (id: number | null) => (bots || []).find((b) => b.id === id)?.name ?? null
  const filterFields = useMemo(() => [
    filterField('status', tx('common:status'), 'select', [{ value: 'active', label: tx('common:active') }, { value: 'inactive', label: tx('common:inactive') }]),
    filterField('reminders', tx('types:reminders'), 'select', [{ value: 'on', label: tx('types:remindersOn') }, { value: 'off', label: tx('types:remindersOff') }]),
    filterField('track_ownership', tx('types:tracksOwnership'), 'boolean'),
    ...(bots?.length ? [filterField('bot', tx('types:reminderBot'), 'select', bots.map((b) => ({ value: String(b.id), label: b.name })))] : []),
  ], [bots])
  const typeValue = (rt: RecordType, slug: string): unknown => ({
    name: rt.name, description: rt.description, fields: rt.fields?.length || 0, status: rt.active ? 'active' : 'inactive',
    reminders: rt.reminder_field_id ? 'on' : 'off', track_ownership: !!rt.track_ownership, bot: rt.telegram_bot_id ? String(rt.telegram_bot_id) : null,
  } as Record<string, unknown>)[slug]
  const view = clientRows(allTypes, t, filterFields, typeValue, (rt) => `${rt.name} ${rt.description ?? ''} ${rt.slug}`)
  const shownTypes = view.rows
  const pager = { page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('common:recordTypes') }

  /* Open the type's record list for users who can browse records */
  const openRecords = (slug: string) => canViewRecords && navigate(`/records/${slug}`)

  /* Bottom action cluster shared by all view formats */
  const typeActions = (rt: RecordType) => (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
      {canEditType && !!seatFields(rt).assignee && (
        <span className="mr-2 inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-gray-500">
          {tx('types:bulkAdd')}
          <Switch checked={rt.bulk_add} label={tx('types:bulkAddForName', { name: rt.name })} title={tx('types:offerSeveralAtOnceWhenAdding')}
            onChange={(on) => setBulkAddMutation.mutate({ typeId: rt.id, value: on })} />
        </span>
      )}
      {canManageFields && (
        <button
          className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-primary transition-colors px-1 py-0.5 whitespace-nowrap"
          onClick={(e) => { e.stopPropagation(); setManaging(rt) }}
        >
          <Settings2 className="h-3.5 w-3.5" />
          {tx('types:manageFields')}
        </button>
      )}
      {canEditType && (
        <button
          className="p-1.5 rounded text-gray-300 hover:text-primary hover:bg-primary/5 transition-colors"
          title={tx('types:editName', { name: rt.name })}
          aria-label={tx('common:editName', { name: rt.name })}
          onClick={(e) => { e.stopPropagation(); setEditingType(rt) }}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
      {canDeleteType && (
        <button
          className="p-1.5 rounded text-gray-300 hover:text-red-600 hover:bg-red-50 transition-colors"
          title={tx('types:deleteName', { name: rt.name })}
          aria-label={tx('common:deleteName', { name: rt.name })}
          onClick={(e) => {
            e.stopPropagation()
            setDeletingType(rt)
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )

  /* Meta chips shared by all view formats */
  const fieldsChip = (rt: RecordType) => (
    <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 whitespace-nowrap">
      {tx('types:countFields', { count: rt.fields?.length || 0 })}
    </span>
  )

  const remindersChip = (rt: RecordType, showOff = false) => (
    rt.reminder_field_id ? (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200/70 px-2 py-0.5 text-[11px] font-medium text-amber-700 whitespace-nowrap shrink-0">
        <CalendarClock className="h-3 w-3" />
        {tx('types:remindersOn')}
      </span>
    ) : showOff ? (
      <span className="inline-flex items-center rounded-full border border-gray-200 px-2 py-0.5 text-[11px] text-gray-400 whitespace-nowrap shrink-0">
        {tx('types:remindersOff')}
      </span>
    ) : null
  )

  const body = (() => {
    if (error) {
      return <div className="p-4 rounded-md bg-red-50 text-red-700 text-sm">{tx('types:failedToLoadRecordTypes')}</div>
    }
    if (isLoading) {
      return <div className="text-gray-500">{tx('types:loading')}</div>
    }
    const footer = (
      <div className="flex shrink-0 items-center rounded-xl border bg-gray-50/70 px-4 py-2 shadow-soft">
        <TablePager shown={shownTypes.length} total={pager.total} noun={pager.noun} page={pager.page} pages={pager.pages} onPage={pager.onPage} pageSize={pager.pageSize} onPageSize={pager.onPageSize} />
      </div>
    )
    if (viewMode !== 'details' && !shownTypes.length) {
      return <div className="rounded-lg border bg-white"><EmptyRows title={allTypes.length ? tx('types:noRecordTypesMatch') : tx('types:noRecordTypesYet')} hint={allTypes.length ? undefined : ''} /></div>
    }
    if (viewMode === 'thumbnail') {
      return (
        <>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {shownTypes.map((rt) => (
            <Card key={rt.id} className="group hover:shadow-md transition-shadow">
              <CardContent className="p-5">
                <div
                  className={canViewRecords ? 'cursor-pointer' : ''}
                  onClick={() => openRecords(rt.slug)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-md bg-gray-50 border flex items-center justify-center shrink-0">
                        <TypeIcon icon={rt.icon} className="h-5 w-5 text-gray-600" />
                      </div>
                      <h3 className="font-semibold text-lg group-hover:text-primary transition-colors truncate" title={rt.name}>{rt.name}</h3>
                    </div>
                    <Badge variant={rt.active ? 'success' : 'secondary'} className="shrink-0">{rt.active ? tx('common:active') : tx('common:inactive')}</Badge>
                  </div>
                  <p className="text-sm text-gray-500 mt-2 line-clamp-2">{rt.description || tx('types:noDescription')}</p>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap mt-4 pt-3 border-t">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    {fieldsChip(rt)}
                    {remindersChip(rt)}
                  </div>
                  <div className="flex items-center gap-1 ml-auto">{typeActions(rt)}</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        {footer}
        </>
      )
    }
    if (viewMode === 'list') {
      return (
        <>
        <div className="border rounded-lg bg-white divide-y shadow-sm">
          {shownTypes.map((rt) => (
            <div key={rt.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-gray-50 transition-colors">
              <div className="h-9 w-9 rounded-md bg-gray-50 border flex items-center justify-center shrink-0">
                <TypeIcon icon={rt.icon} className="h-5 w-5 text-gray-600" />
              </div>
              <button
                className={nameLinkCls(canViewRecords)}
                onClick={() => openRecords(rt.slug)}
                title={rt.name}
              >
                {rt.name}
              </button>
              <span className="text-sm text-gray-500 truncate hidden sm:block flex-1 min-w-[100px]">{rt.description || tx('types:noDescription')}</span>
              {fieldsChip(rt)}
              {remindersChip(rt)}
              <Badge variant={rt.active ? 'success' : 'secondary'} className="shrink-0">{rt.active ? tx('common:active') : tx('common:inactive')}</Badge>
              <div className="flex items-center gap-1 sm:ml-auto">{typeActions(rt)}</div>
            </div>
          ))}
        </div>
        {footer}
        </>
      )
    }
    // details
    const columns: Column<RecordType>[] = [
      { id: 'name', label: tx('common:type'), sort: 'name', locked: true, render: (rt) => (
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-md bg-gray-50 border flex items-center justify-center shrink-0">
            <TypeIcon icon={rt.icon} className="h-4 w-4 text-gray-600" />
          </div>
          <button className={nameLinkCls(canViewRecords)} onClick={(e) => { e.stopPropagation(); openRecords(rt.slug) }} title={rt.name}>{rt.name}</button>
        </div>
      ) },
      { id: 'description', label: tx('common:description'), sort: 'description', className: 'max-w-[320px] truncate text-gray-500', render: (rt) => <span title={rt.description || ''}>{rt.description || tx('types:noDescription')}</span> },
      { id: 'fields', label: tx('types:fields'), sort: 'fields', render: (rt) => fieldsChip(rt) },
      { id: 'reminders', label: tx('types:reminders'), sort: 'reminders', render: (rt) => remindersChip(rt, true) },
      { id: 'bot', label: tx('types:reminderBot'), render: (rt) => botName(rt.telegram_bot_id) || <span className="text-gray-400">-</span> },
      { id: 'ownership', label: tx('types:ownership'), render: (rt) => rt.track_ownership ? tx('types:tracked') : <span className="text-gray-400">-</span> },
      { id: 'status', label: tx('common:status'), sort: 'status', render: (rt) => <Badge variant={rt.active ? 'success' : 'secondary'}>{rt.active ? tx('common:active') : tx('common:inactive')}</Badge> },
    ]
    return (
      <DataTable rows={shownTypes} rowKey={(rt) => rt.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        onRowClick={canViewRecords ? (rt) => openRecords(rt.slug) : undefined} actions={(rt) => typeActions(rt)}
        empty={<EmptyRows title={allTypes.length ? tx('types:noRecordTypesMatch') : tx('types:noRecordTypesYet')} hint={allTypes.length ? undefined : canCreateType ? tx('types:createOneToStartTrackingRenewals') : ''} />}
        pager={pager} />
    )
  })()

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{tx('types:recordTypes')}</h1>
          <p className="text-sm text-gray-500">
            {canViewRecords ? canManageFields ? tx('types:clickATypeToViewIts') : tx('types:clickATypeToViewIts2') : canManageFields ? tx('types:manageTheFieldsOfEachRecord') : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canCreateType && <Button onClick={() => setShowCreate(true)}>{tx('types:createRecordType')}</Button>}
        </div>
      </div>

      <TableToolbar state={t} searchPlaceholder={tx('types:searchRecordTypes')} filterFields={filterFields} sorts={TYPE_SORTS}
        columns={viewMode === 'details' ? TYPE_COLUMNS : undefined}>
        <ViewSwitcher mode={viewMode} onChange={changeViewMode} />
      </TableToolbar>

      {body}

      {/* Manage fields modal */}
      {managing && (
        <FieldManagerModal
          recordType={(recordTypes || []).find((rt) => rt.id === managing.id) ?? managing}
          onClose={() => setManaging(null)}
          onAddField={(typeId, payload) => addFieldMutation.mutate({ typeId, payload })}
          onDeleteField={(f) => deleteFieldMutation.mutate(f)}
          onEditField={(f, payload) => editFieldMutation.mutate({ fieldId: f.id, payload })}
              onSetReminder={(typeId, fieldId) => setReminderMutation.mutate({ typeId, fieldId })}
              onSetOwnership={(typeId, value) => setOwnershipMutation.mutate({ typeId, value })}
              onSetBulkAdd={(typeId, value) => setBulkAddMutation.mutate({ typeId, value })}
          onReorder={(typeId, ids) => reorderMutation.mutate({ typeId, ids })}
          onAddOption={(fieldId, value) => addOptionMutation.mutate({ fieldId, value })}
          onDeleteOption={(fieldId, optionId) => deleteOptionMutation.mutate({ fieldId, optionId })}
          onSetBot={(typeId, botId) => setBotMutation.mutate({ typeId, botId })}
          busy={busy}
        />
      )}

      {/* Edit type modal (admin) */}
      {editingType && (
        <EditTypeModal
          recordType={editingType}
          onClose={() => setEditingType(null)}
          onSave={(payload) => editTypeMutation.mutate({ typeId: editingType.id, payload })}
          busy={editTypeMutation.isPending}
        />
      )}

      {/* Double-confirmation delete modal */}
      {deletingType && (
        <DeleteTypeModal
          recordType={deletingType}
          recordCount={allTypes.find((rt) => rt.id === deletingType.id)?.fields?.length ?? 0}
          onClose={() => setDeletingType(null)}
          onConfirm={() => deleteTypeMutation.mutate(deletingType.id)}
          busy={deleteTypeMutation.isPending}
        />
      )}

      {/* Create modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setShowCreate(false)}>
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white rounded-lg shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <h2 className="text-lg font-semibold">{tx('types:createRecordType2')}</h2>
              <button onClick={() => setShowCreate(false)} className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600" aria-label={tx('common:close')}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {formError && <div className="p-3 rounded-md bg-red-50 text-red-700 text-sm">{formError}</div>}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1 md:col-span-1">
                  <label className="text-xs font-medium text-gray-500">{tx('types:name')}</label>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tx('types:eGInsurance')} required />
                </div>
                <div className="space-y-1 md:col-span-1">
                  <label className="text-xs font-medium text-gray-500">{tx('common:description')}</label>
                  <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={tx('common:optional')} />
                </div>
                <div className="space-y-1 md:col-span-1">
                  <label className="text-xs font-medium text-gray-500">{tx('types:icon')}</label>
                  <IconPicker value={form.icon} onChange={(v) => setForm({ ...form, icon: v })} />
                </div>
              </div>

              {canViewBots && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-500 flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5" />{' '}{tx('types:reminderBotOptional')}
                </label>
                <Select
                  className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                  value={form.telegram_bot_id}
                  onChange={(e) => setForm({ ...form, telegram_bot_id: e.target.value })}
                >
                  <option value="">{tx('types:eachRecipientsOwnBot')}</option>
                  {(bots || []).map((b) => (
                    <option key={b.id} value={b.id}>{b.active ? b.name : tx('common:nameInactive', { name: b.name })}</option>
                  ))}
                </Select>
                <p className="text-xs text-gray-400">{tx('types:whenSetRemindersForThisType')}</p>
              </div>
              )}


              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-gray-700">
                    <Rich k="types:fieldsDefineAtLeastOne" c={{ s: <span className="text-gray-400 font-normal" /> }} />
                  </h3>
                  <Button type="button" variant="outline" size="sm" onClick={() => setFieldDrafts([...fieldDrafts, emptyField()])}>
                    <Plus className="h-4 w-4 mr-1" />{' '}{tx('common:addField')}
                  </Button>
                </div>

                <div className="space-y-2">
                  {fieldDrafts.map((draft, idx) => {
                    const needsOptions = draft.field_type === 'select' || draft.field_type === 'multi_select'
                    const update = (patch: Partial<FieldDraft>) => {
                      const next = [...fieldDrafts]
                      next[idx] = { ...next[idx], ...patch }
                      setFieldDrafts(next)
                    }
                    return (
                      <div key={idx} className="rounded-md border p-3 bg-gray-50 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-gray-400">{tx('types:fieldIdx', { idx: idx + 1 })}</span>
                          <button
                            type="button"
                            className="p-1 rounded text-gray-300 hover:text-red-600 hover:bg-red-50 disabled:opacity-30"
                            onClick={() => setFieldDrafts(fieldDrafts.filter((_, i) => i !== idx))}
                            disabled={fieldDrafts.length <= 1}
                            title={fieldDrafts.length <= 1 ? tx('types:atLeastOneFieldIsRequired') : tx('common:remove')}
                            aria-label={tx('types:removeFieldIdx', { idx: idx + 1 })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-gray-500">{tx('types:fieldName')}</label>
                            <Input
                              className="h-9"
                              placeholder={tx('types:eGPolicyNumber')}
                              value={draft.name}
                              onChange={(e) => update({ name: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-gray-500">{tx('common:type')}</label>
                            <Select
                              className="h-9"
                              value={draft.field_type}
                              onChange={(e) => update({ field_type: e.target.value })}
                            >
                              {FIELD_TYPES.map((ft) => (
                                <option key={ft.value} value={ft.value}>{ft.label}</option>
                              ))}
                            </Select>
                          </div>
                        </div>
                        <div className="flex flex-col md:flex-row md:items-end gap-2.5">
                          <div className="space-y-1 flex-1">
                            <label className="text-xs font-medium text-gray-500">
                              {needsOptions ? tx('types:dropdownOptionsCommaSeparated') : tx('types:helpTextOptional')}
                            </label>
                            <Input
                              className="h-9"
                              placeholder={needsOptions ? tx('types:activePendingClosed') : tx('types:shownUnderTheFieldInForms')}
                              value={needsOptions ? draft.options : draft.help_text}
                              onChange={(e) => update(needsOptions ? { options: e.target.value } : { help_text: e.target.value })}
                            />
                          </div>
                          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer pb-2">
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              checked={draft.required}
                              onChange={(e) => update({ required: e.target.checked })}
                            />
                            {tx('types:required')}
                          </label>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </form>
            <div className="flex justify-end gap-2 px-6 py-4 border-t">
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>{tx('common:cancel')}</Button>
              <Button onClick={handleCreate} loading={createMutation.isPending}>
                {createMutation.isPending ? tx('types:creating') : tx('types:createRecordType3')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function EditFieldModal({ field, onClose, onSave, busy }: {
  field: RecordField
  onClose: () => void
  onSave: (payload: unknown) => void
  busy: boolean
}) {
  const [form, setForm] = useState({ name: field.name, field_type: field.field_type, required: field.required })
  const isCurrentType = form.field_type === field.field_type
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-h-[90dvh] max-w-sm overflow-y-auto bg-white rounded-lg shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h2 className="text-base font-semibold">{tx('types:editField')}</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600" aria-label={tx('common:close')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!form.name.trim()) return
            onSave({
              name: form.name.trim(),
              field_type: form.field_type,
              required: form.required,
            })
          }}
          className="px-5 py-4 space-y-4"
        >
          <div className="space-y-1">
            <label className="text-sm font-medium">{tx('types:fieldName')}{' '}<span className="text-red-500">*</span></label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
            <p className="text-xs text-gray-400">{tx('types:renamingKeepsTheValuesAlreadyStored')}</p>
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">{tx('types:fieldType')}</label>
            <Select
              value={form.field_type}
              onChange={(e) => setForm({ ...form, field_type: e.target.value })}
            >
              {FIELD_TYPES.map((ft) => (
                <option key={ft.value} value={ft.value}>{ft.label}</option>
              ))}
            </Select>
            {!isCurrentType && (
              <p className="text-xs text-amber-600">
                {tx('types:changingTheTypeChangesHowExisting')}
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={form.required}
              onChange={(e) => setForm({ ...form, required: e.target.checked })}
            />
            {tx('types:required')}
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>{tx('common:saveChanges')}</Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function OptionAddForm({ busy, onAdd }: { busy: boolean; onAdd: (value: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <form
      className="flex gap-1.5 pt-1"
      onSubmit={(e) => {
        e.preventDefault()
        const v = value.trim()
        if (!v) return
        onAdd(v)
        setValue('')
      }}
    >
      <Input
        className="h-8 text-xs"
        placeholder={tx('types:newOptionEGActive')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" size="sm" className="h-8" disabled={busy || !value.trim()}>
        <Plus className="h-3.5 w-3.5" />
      </Button>
    </form>
  )
}

/* ---------------- Double-confirm delete modal ---------------- */

function DeleteTypeModal({ recordType, recordCount, onClose, onConfirm, busy }: {
  recordType: RecordType
  recordCount: number
  onClose: () => void
  onConfirm: () => void
  busy: boolean
}) {
  const [step, setStep] = useState<1 | 2>(1)
  const [ack, setAck] = useState(false)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-h-[90dvh] max-w-md overflow-y-auto bg-white rounded-lg shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h2 className="text-base font-semibold flex items-center gap-2 text-red-600">
            <TriangleAlert className="h-5 w-5" />
            {step === 1 ? tx('types:deleteRecordType') : tx('types:finalConfirmation')}
          </h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600" aria-label={tx('common:close')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        {step === 1 ? (
          <div className="px-5 py-4 space-y-4">
            <p className="text-sm text-gray-700">
              <Rich k="types:youAreAboutToDeleteName" v={{ name: recordType.name }} c={{ s: <span className="font-semibold" /> }} />
            </p>
            <div className="p-3 rounded-md bg-red-50 text-red-700 text-sm space-y-1">
              <p><Rich k="types:everyRecordOfThisTypeWill" c={{ strong: <strong /> }} /></p>
              <p className="text-xs text-red-500">{tx('types:thisIncludesAllFieldValuesImported')}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
              <Button type="button" className="bg-red-600 hover:bg-red-700 text-white" onClick={() => setStep(2)}>
                {tx('common:continue')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="px-5 py-4 space-y-4">
            <p className="text-sm text-gray-700">
              <Rich k={recordCount > 0 ? 'types:deleteWithFields' : 'types:deleteType'} v={{ name: recordType.name, count: recordCount }} c={{ s: <span className="font-semibold" /> }} />
            </p>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-600" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span className="text-gray-700">{tx('types:iUnderstandThisActionIsPermanent')}</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>{tx('common:keepIt')}</Button>
              <Button
                type="button"
                className="bg-red-600 hover:bg-red-700 text-white"
                disabled={!ack || busy}
                onClick={onConfirm}
              >
                {busy ? tx('types:deleting') : tx('common:deletePermanently')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------- Edit record type (name / description / icon) ---------------- */

function EditTypeModal({ recordType, onClose, onSave, busy }: {
  recordType: RecordType
  onClose: () => void
  onSave: (payload: { name: string; description: string | null; icon: string | null }) => void
  busy: boolean
}) {
  const [form, setForm] = useState({
    name: recordType.name,
    description: recordType.description || '',
    icon: recordType.icon || '',
  })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) return
    onSave({
      name: form.name.trim(),
      description: form.description.trim() || null,
      icon: form.icon || null,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-h-[90dvh] max-w-md overflow-y-auto bg-white rounded-lg shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h2 className="text-base font-semibold">{tx('types:editRecordType')}</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600" aria-label={tx('common:close')}>
          <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={submit} className="px-5 py-4 space-y-4">
          <div className="space-y-1">
            <label className="text-sm font-medium">{tx('common:name')}{' '}<span className="text-red-500">*</span></label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">{tx('common:description')}</label>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={tx('common:optional')} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">{tx('types:icon')}</label>
            <IconPicker value={form.icon} onChange={(v) => setForm({ ...form, icon: v })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>
              {busy ? tx('common:saving2') : tx('common:saveChanges')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

const EARLY_PRESETS = [7, 14, 30, 60, 90]

/** Type-wide "renew N days before expiry" (e.g. domains renewed 30 days early). */
function RenewEarlySetting({ recordType }: { recordType: RecordType }) {
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: async (days: number) => api.put(`/record-types/${recordType.id}`, { renew_before_days: days }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['record-types'] }); toast.success(tx('types:renewalTimingSaved')) },
    onError: (err: any) => toast.error(err?.response?.data?.error?.message || tx('types:couldNotSaveRenewalTiming')),
  })
  const current = recordType.renew_before_days ?? 0
  return (
    <div>
      <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1.5">
        <CalendarClock className="h-4 w-4 text-gray-400" />
        {tx('types:renewEarly')}
      </label>
      <Select
        className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
        value={current}
        disabled={save.isPending}
        onChange={(e) => save.mutate(Number(e.target.value))}
      >
        <option value={0}>{tx('types:onTheExpiryDate')}</option>
        {!EARLY_PRESETS.includes(current) && current > 0 && <option value={current}>{tx('types:currentDaysBeforeExpiry', { current })}</option>}
        {EARLY_PRESETS.map((d) => <option key={d} value={d}>{tx('types:dateDaysBeforeExpiry', { date: d })}</option>)}
      </Select>
      <p className="text-xs text-gray-400 mt-1">
        {tx('types:autoRenewRecordsRenewThisMany')}
      </p>
    </div>
  )
}
