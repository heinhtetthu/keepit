import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import SearchableSelect from '@/components/SearchableSelect'
import { useDefaultCurrency } from '@/components/CurrencyInput'
import { seatFields } from '@/lib/seats'
import { cn } from '@/lib/utils'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { useHolders, type Holder } from '@/lib/holders'
import type { RecordType, RecordField } from '../types'

export interface EditableRecord {
  updated_at?: string
  id: number
  name: string
  status: string
  values: { [fieldSlug: string]: any }
}

interface Props {
  recordType: RecordType
  record?: EditableRecord | null
  onClose: () => void
  onSaved?: () => void
}

export const emptyFormValues = (fields: RecordField[], record?: EditableRecord | null): Record<string, any> => {
  const vals: Record<string, any> = {}
  for (const f of fields) {
    if (f.field_type === 'boolean') vals[f.slug] = false
    else if (f.field_type === 'multi_select') vals[f.slug] = []
    else vals[f.slug] = f.default_value ?? ''
  }
  if (record?.values) {
    for (const [slug, value] of Object.entries(record.values)) {
      if (slug in vals) vals[slug] = value ?? (vals[slug] ?? '')
    }
  }
  return vals
}

const ASSIGNEE_FIELD_NAMES = ['Assigned To', 'Assignee', 'Holder', 'User']
const PRODUCT_FIELD_NAMES = ['Product Name', 'Product', 'License Plan']
const CUSTOM_ASSIGNEE = '__cust_emp__'
const CUSTOM_BU = '__cust_bu__'
/** A manual entry that was opened but not typed yet is not a value. */
export const isEmptyValue = (v: unknown) => v === '' || v == null || v === CUSTOM_ASSIGNEE || v === CUSTOM_BU || (Array.isArray(v) && v.length === 0)

/** New records start in the workspace's default currency when the type has a Currency field without a default of its own. */
export function useCurrencyPrefill(recordType: RecordType, setValues: (change: (v: Record<string, any>) => Record<string, any>) => void, enabled: boolean, resetKey?: string) {
  const code = useDefaultCurrency()
  const field = seatFields(recordType).currency
  const fits = !!field && (field.field_type === 'text' || (field.field_type === 'select' && field.options?.some((o) => o.value === code)))
  useEffect(() => {
    if (enabled && code && fits && field) setValues((v) => (v[field.slug] ? v : { ...v, [field.slug]: code }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, code, fits, field?.slug, resetKey])
}

export default function DynamicForm({ recordType, record, onClose, onSaved }: Props) {
  const queryClient = useQueryClient()
  const isTracked = !!recordType.track_ownership
  const [values, setValues] = useState<Record<string, any>>(() => emptyFormValues(recordType.fields, record))
  const [name, setName] = useState(record?.name ?? '')
  const [status, setStatus] = useState(record?.status ?? 'active')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [nameTouched, setNameTouched] = useState(false)

  const activeFields = (recordType.fields || [])
    .filter((f) => f.active)
    .sort((a, b) => a.display_order - b.display_order)

  const { holders } = useHolders(isTracked || activeFields.some((f) => f.field_type === 'employee'))

  const { data: businessUnits } = useQuery<{ id: number; name: string; active: boolean }[]>({
    queryKey: ['business-units'],
    queryFn: async () => (await api.get('/business-units')).data,
    enabled: activeFields.some((f) => f.field_type === 'business_unit'),
    retry: 1,
  })

  const productField = activeFields.find((f) => PRODUCT_FIELD_NAMES.includes(f.name))
  const assigneeField = activeFields.find((f) => f.field_type === 'employee' || ASSIGNEE_FIELD_NAMES.includes(f.name))

  // Suggested display name for ownership-tracked types: "{Product Name} - {Assigned To}".
  const productLabel = (() => {
    if (!productField) return null
    const v = values[productField.slug]
    if (!v) return null
    const opt = (productField.options || []).find((o) => o.value === v)
    return (opt?.label || String(v))
  })()
  const suggestedName = isTracked
    ? [productLabel, values[assigneeField?.slug ?? '']].filter(Boolean).join(' - ')
    : ''

  // Auto-fill the Name while the user fills the form (create mode only, until touched).
  useEffect(() => {
    if (!isTracked || record || nameTouched) return
    if (suggestedName) setName(suggestedName)
  }, [suggestedName]) // eslint-disable-line react-hooks/exhaustive-deps

  const autoNameMismatch = !!suggestedName && name.trim() !== suggestedName
  const applyAutoName = () => { setName(suggestedName); setNameTouched(false) }

  const fieldsKey = JSON.stringify((recordType.fields || []).map((f) => [f.slug, f.active, (f.options || []).map((o) => o.value)]))
  useEffect(() => {
    setValues(emptyFormValues(recordType.fields, record))
    setName(record?.name ?? '')
    setStatus(record?.status ?? 'active')
    setFieldErrors({})
    setNameTouched(false)
    // Re-derive the form when fields/options change (e.g. options edited in Settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordType.id, record?.id, fieldsKey])

  useCurrencyPrefill(recordType, setValues, !record, fieldsKey)

  const validate = (): boolean => {
    const errs: Record<string, string> = {}
    for (const f of activeFields) {
      const v = values[f.slug]
      const empty = v === '' || v === null || v === undefined ||
        (Array.isArray(v) && v.length === 0)
      if (f.required && empty && !(record && f.field_type === 'secret')) errs[f.slug] = tx('records:nameIsRequiredField', { name: f.name })
    }
    setFieldErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setFieldErrors({})
    if (!name.trim()) {
      setError(tx('records:nameIsRequired'))
      return
    }
    if (!validate()) return
    setLoading(true)
    try {
      const payload = {
        name: name.trim(),
        status,
        values: activeFields
          .map((f) => ({ field_id: f.id, value: values[f.slug] }))
          .filter((v) => v.value !== '' && v.value !== null && !(Array.isArray(v.value) && v.value.length === 0)),
      }
      if (record) {
        await api.put(`/records/${record.id}`, { ...payload, expected_updated_at: record.updated_at })
      } else {
        await api.post(`/records/by-type/${recordType.id}`, payload)
      }
      queryClient.invalidateQueries({ queryKey: ['records'] })
      queryClient.invalidateQueries({ queryKey: ['record'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onSaved?.()
      onClose()
    } catch (err: any) {
      const detail = err.response?.data
      const msg =
        detail?.error?.message ||
        detail?.detail?.error?.message ||
        (typeof detail?.detail === 'string' ? detail.detail : null) ||
        err.message ||
        tx('records:failedToSaveRecord')
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  /** On license types the email and unit follow the person or shared account that is picked. */
  const pickHolder = (v: any) => {
    setValue(assigneeField!.slug, v)
    const holder = isTracked ? holders.find((h) => h.name === v) : null
    if (!isTracked || (v && !holder)) return
    const sf = seatFields(recordType)
    if (sf.email) setValue(sf.email.slug, holder?.email ?? '')
    if (sf.businessUnit && holder?.business_units.length === 1) setValue(sf.businessUnit.slug, holder.business_units[0])
  }

  const setValue = (slug: string, value: any) => {
    setValues((prev) => ({ ...prev, [slug]: value }))
    setFieldErrors((prev) => {
      if (!prev[slug]) return prev
      const next = { ...prev }
      delete next[slug]
      return next
    })
  }

  const renderField = (field: RecordField) => (
    <RecordFieldInput field={field} value={values[field.slug]} error={fieldErrors[field.slug]} editing={!!record}
      onChange={(v) => (field.id === assigneeField?.id ? pickHolder(v) : setValue(field.slug, v))} holders={holders} businessUnits={businessUnits} />
  )

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <Card className="w-full sm:max-w-2xl max-h-[94vh] sm:max-h-[90vh] rounded-t-xl sm:rounded-xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <CardHeader className="p-4 sm:p-6 pb-2 border-b bg-white z-10">
          <CardTitle className="text-lg">{record ? tx('common:editName', { name: recordType.name }) : tx('records:addName', { name: recordType.name })}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 min-h-0 flex-1 overflow-y-auto">
          <form onSubmit={handleSubmit} className="space-y-4" id="record-form">
            {error && (
              <div className="p-3 rounded-md bg-red-50 text-red-700 text-sm">
                {error}
                {Object.keys(fieldErrors).length > 0 && (
                  <ul className="mt-1 list-disc list-inside text-xs">
                    {Object.entries(fieldErrors).map(([slug, msg]) => (
                      <li key={slug}>{msg}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <div className="space-y-1">
                <label className="text-sm font-medium">
                  {tx('common:name')}{' '}<span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2">
                  <Input value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true) }} required />
                  {isTracked && autoNameMismatch && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-10 shrink-0"
                      title={tx('records:useSuggestedName', { suggestedName })}
                      onClick={applyAutoName}
                    >
                      <RefreshCw className="h-3.5 w-3.5 mr-1" />
                      {tx('records:autoName')}
                    </Button>
                  )}
                </div>
                {isTracked && (
                  <p className="text-xs text-gray-400">
                    {suggestedName ? <><Rich k="records:suggestedSuggestedName" v={{ suggestedName }} c={{ s: <span className="font-medium" /> }} /></> : tx('records:fillsAutomaticallyAsProductNameAssigned')}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">{tx('records:businessStatus')}</label>
                <SearchableSelect
                  options={[
                    { value: 'active', label: tx('common:active') },
                    { value: 'inactive', label: tx('common:inactive') },
                    { value: 'pending', label: tx('records:pending') },
                    { value: 'expired', label: tx('common:expired') },
                  ]}
                  value={status}
                  onChange={(v) => setStatus(v as string)}
                  placeholder={tx('records:selectStatus')}
                />
              </div>
            </div>
            {activeFields.map((field) => (
              <div key={field.id} className={field.field_type === 'long_text' ? 'col-span-full' : ''}>
                {renderField(field)}
              </div>
            ))}
          </form>
        </CardContent>
        {/* Sticky footer */}
        <div className="border-t bg-gray-50 p-3 sm:p-4 flex justify-end gap-2 sticky bottom-0 sm:static">
          <Button type="button" variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
          <Button type="submit" form="record-form" disabled={loading}>
            {loading ? record ? tx('common:saving') : tx('common:saving') : record ? tx('records:saveChanges') : tx('records:createRecord')}
          </Button>
        </div>
      </Card>
    </div>
  )
}

/** The right input for a record field, with its label, help and error. */
export function RecordFieldInput({ field, value: v, onChange, error: err, holders, businessUnits, editing, bare }: {
  field: RecordField; value: any; onChange: (v: any) => void; error?: string
  holders?: Holder[]; businessUnits?: { id: number; name: string; active: boolean }[]
  /** An existing record: a blank secret keeps the stored one. */
  editing?: boolean
  /** Only the control, for table rows that have a column heading. */
  bare?: boolean
}) {
  const label = (
    <label className="text-sm font-medium">
      {field.name} {field.required && <span className="text-red-500">*</span>}
    </label>
  )
  const errorText = err ? <p className="text-xs text-red-600">{err}</p> : null
  const helpText = field.help_text ? <p className="text-xs text-gray-500">{field.help_text}</p> : null

  const wrap = (input: React.ReactNode) => bare ? <>{input}{errorText}</> : (
    <div className="space-y-1">
      {label}
      {input}
      {errorText}
      {helpText}
    </div>
  )

  // Employee field: pick an employee or a shared account (Employees page).
  if (field.field_type === 'employee') {
    const emps = holders || []
    const isCustom = v === CUSTOM_ASSIGNEE || (!!v && !emps.some((e) => e.name === v))
    if (!isCustom) {
      return wrap(
        <SearchableSelect
          options={[
            ...emps.map((e) => {
              const bus = [...(e.shared ? [tx('common:shared')] : []), ...e.business_units]
              const buTag = bus.length ? bus.slice(0, 2).join(' / ') + (bus.length > 2 ? '…' : '') : null
              return { value: e.name, label: buTag ? `${e.name} · ${buTag}` : e.name, keywords: e.email ?? '' }
            }),
            { value: CUSTOM_ASSIGNEE, label: tx('records:otherTypeManually') },
          ]}
          value={v ?? ''}
          onChange={(val) => onChange(val)}
          placeholder={field.required ? tx('records:selectAHolder') : tx('records:selectAHolderOrLeaveEmpty')}
        />
      )
    }
    return wrap(
      <div className="space-y-1">
        <Input
          type="text"
          value={v === CUSTOM_ASSIGNEE ? '' : (v ?? '')}
          onChange={(e) => onChange(e.target.value)}
          placeholder={tx('records:teamExternalName')}
        />
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => onChange('')}>
          {tx('records:backToTheList')}
        </button>
      </div>
    )
  }

  // Business unit field: pick from the business unit master list (Settings → Employees).
  if (field.field_type === 'business_unit') {
    const bus = (businessUnits || []).map((b) => ({ value: b.name, label: b.name }))
    const isCustom = v === CUSTOM_BU || (!!v && !bus.some((b) => b.value === v))
    if (!isCustom) {
      return wrap(
        <SearchableSelect
          options={[
            ...bus,
            { value: CUSTOM_BU, label: tx('records:otherTypeManually') },
          ]}
          value={v ?? ''}
          onChange={(val) => onChange(val)}
          placeholder={field.required ? tx('records:selectBusinessUnit') : tx('records:selectBusinessUnitOrLeaveEmpty')}
        />
      )
    }
    return wrap(
      <div className="space-y-1">
        <Input
          type="text"
          value={v === CUSTOM_BU ? '' : (v ?? '')}
          onChange={(e) => onChange(e.target.value)}
          placeholder={tx('records:businessUnitName')}
        />
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => onChange('')}>
          {tx('records:backToBusinessUnitList')}
        </button>
      </div>
    )
  }

  switch (field.field_type) {
    case 'secret':
      return wrap(<div className="space-y-1"><Input type="password" autoComplete="new-password" value={v ?? ''} onChange={e => onChange(e.target.value)} placeholder={editing ? tx('records:leaveBlankToKeepProtectedValue') : tx('records:protectedValue')} /><p className="text-xs text-gray-500">{tx('records:encryptedAndMaskedNotSearchableOr')}</p></div>)
    case 'long_text':
      return wrap(
        <textarea
          className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={v ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'boolean':
      return wrap(
        <div className="flex w-fit rounded-md border border-input overflow-hidden" role="group" aria-label={field.name}>
          {[
            { label: tx('common:no'), value: false },
            { label: tx('common:yes'), value: true },
          ].map((opt) => {
            const active = v === opt.value || (v == null && opt.value === false)
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => onChange(opt.value)}
                className={cn(
                  'px-4 py-2 text-sm font-medium transition-colors',
                  active
                    ? opt.value
                      ? 'bg-emerald-500 text-white'
                      : 'bg-gray-400 text-white'
                    : 'bg-white text-gray-500 hover:bg-gray-50',
                )}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )
    case 'select':
      return wrap(
        <SearchableSelect
          options={(field.options || []).map((opt) => ({ value: opt.value, label: opt.label }))}
          value={v ?? ''}
          onChange={(val) => onChange(val as string)}
          placeholder={tx('records:select')}
        />
      )
    case 'multi_select':
      return wrap(
        <SearchableSelect
          multiple
          options={(field.options || []).map((opt) => ({ value: opt.value, label: opt.label }))}
          value={Array.isArray(v) ? v : []}
          onChange={(val) => onChange(val as string[])}
          placeholder={tx('records:selectOneOrMore')}
        />
      )
    case 'integer':
    case 'decimal':
    case 'currency':
    case 'percentage':
      return wrap(
        <Input
          type="number"
          step={field.field_type === 'integer' ? 1 : 'any'}
          value={v ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
    case 'date':
      return wrap(<Input type="date" value={v ?? ''} onChange={(e) => onChange(e.target.value)} />)
    case 'datetime':
      return wrap(<Input type="datetime-local" value={v ?? ''} onChange={(e) => onChange(e.target.value)} />)
    case 'email':
      return wrap(<Input type="email" value={v ?? ''} onChange={(e) => onChange(e.target.value)} />)
    case 'url':
      return wrap(<Input type="url" value={v ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="https://" />)
    case 'phone':
      return wrap(<Input type="tel" value={v ?? ''} onChange={(e) => onChange(e.target.value)} />)
    default:
      return wrap(<Input type="text" value={v ?? ''} onChange={(e) => onChange(e.target.value)} />)
  }
}
