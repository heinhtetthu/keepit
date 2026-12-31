import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ClipboardPaste, Copy, FileText, Plus, UsersRound, X } from 'lucide-react'
import { errorMessage, useApi } from '@workspace/core'
import api from '@/lib/api'
import Modal from '@/components/ui/modal'
import Combobox from '@/components/ui/combobox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import { canBulkAdd, seatFields } from '@/lib/seats'
import { cn } from '@/lib/utils'
import { holderIds, useHolders, type Holder } from '@/lib/holders'
import type { RecordField, RecordType } from '../types'
import DynamicForm, { RecordFieldInput, emptyFormValues, isEmptyValue, useCurrencyPrefill } from './DynamicForm'

/** How the server names a seat nobody holds; part of the record's name, so never translated. */
const NO_HOLDER = 'Unassigned'

const MAX = 200

/** One form, unless the type has bulk add on (Record types) and a holder field: then it first asks one record or several. */
export default function AddRecords({ recordType, onClose, onSaved }: { recordType: RecordType; onClose: () => void; onSaved?: () => void }) {
  const [mode, setMode] = useState<'ask' | 'one' | 'many'>(canBulkAdd(recordType) ? 'ask' : 'one')
  if (mode === 'one') return <DynamicForm recordType={recordType} onClose={onClose} onSaved={onSaved} />
  if (mode === 'many') return <BulkRecords recordType={recordType} onBack={() => setMode('ask')} onClose={onClose} onSaved={onSaved} />
  const choices = [
    { id: 'one' as const, icon: <FileText className="h-5 w-5" />, title: tx('records:oneRecord'), text: tx('records:aSingleLicenceSeatOrSubscription') },
    { id: 'many' as const, icon: <Copy className="h-5 w-5" />, title: tx('records:severalAtOnce'), text: tx('records:fillInTheSharedDetailsOnce') },
  ]
  return (
    <Modal title={tx('records:addToName', { name: recordType.name })} subtitle={tx('records:howManyAreYouAdding')} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        {choices.map((c) => (
          <button key={c.id} type="button" onClick={() => setMode(c.id)}
            className="press card-hover flex flex-col items-start gap-2 rounded-xl border p-4 text-left hover:border-primary focus-visible:border-primary focus-visible:shadow-glow focus-visible:outline-none">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-soft text-primary">{c.icon}</span>
            <span className="text-sm font-semibold text-gray-900">{c.title}</span>
            <span className="text-xs leading-relaxed text-gray-500">{c.text}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

/** `who`: an employee or shared account (Holder.key); `holder`: a typed name. */
interface Row { key: number; who: string | null; holder: string | null; name: string; values: Record<string, unknown> }
let nextKey = 1
const blank = (): Row => ({ key: nextKey++, who: null, holder: null, name: '', values: {} })
/** Fields that usually differ from one licence to the next. */
const startsDifferent = (f: RecordField) => f.field_type === 'secret' || /\b(key|serial|licen[cs]e (no|number|id)|asset tag|phone|extension)\b/i.test(f.name)

function BulkRecords({ recordType, onBack, onClose, onSaved }: { recordType: RecordType; onBack: () => void; onClose: () => void; onSaved?: () => void }) {
  const core = useApi()
  const qc = useQueryClient()
  const sf = seatFields(recordType)
  const seats = !!sf.assignee
  // The holder, their email and unit come from the person picked in step 2.
  const fields = useMemo(() => (recordType.fields || []).filter((f) => f.active && f.id !== sf.assignee?.id && f.id !== sf.email?.id)
    .sort((a, b) => a.display_order - b.display_order), [recordType.fields, sf.assignee?.id, sf.email?.id])
  const [step, setStep] = useState<1 | 2>(1)
  const [values, setValues] = useState<Record<string, unknown>>(() => emptyFormValues(recordType.fields || []))
  useCurrencyPrefill(recordType, setValues, true)
  const [each, setEach] = useState<Set<string>>(() => new Set(fields.filter(startsDifferent).map((f) => f.slug)))
  const [baseName, setBaseName] = useState('')
  const [status, setStatus] = useState('active')
  const [count, setCount] = useState('5')
  const [rows, setRows] = useState<Row[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [tool, setTool] = useState<'people' | 'paste' | null>(null)

  const { holders, options: people, byKey } = useHolders()
  const { data: businessUnits } = useQuery<{ id: number; name: string; active: boolean }[]>({
    queryKey: ['business-units'], queryFn: async () => (await api.get('/business-units')).data, enabled: fields.some((f) => f.field_type === 'business_unit'),
  })
  const perRow = fields.filter((f) => each.has(f.slug))
  const shared = fields.filter((f) => !each.has(f.slug))
  /** Where the second column of a pasted list goes, such as the licence key. */
  const textField = perRow.find((f) => f.field_type === 'text' || f.field_type === 'secret')
  const productLabel = (() => {
    const f = sf.product
    const v = f && !each.has(f.slug) ? values[f.slug] : null
    return v ? f!.options?.find((o) => o.value === v)?.label || String(v) : null
  })()
  const n = Math.trunc(Number(count))
  const countOk = n >= 1 && n <= MAX

  const toStep2 = () => {
    const bad: Record<string, string> = {}
    for (const f of shared) if (f.required && isEmptyValue(values[f.slug]) && !(seats && f.id === sf.businessUnit?.id)) bad[f.slug] = tx('records:nameIsRequiredField', { name: f.name })
    if (!seats && !baseName.trim()) bad.__name = tx('records:nameIsRequired')
    if (!countOk) bad.__count = tx('records:enterANumber', { max: MAX })
    setErrors(bad)
    if (Object.keys(bad).length) return
    // Keep what was already paired when coming back to change the details.
    setRows((now) => (now.length > n ? [...now.filter(filled), ...now.filter((r) => !filled(r))].slice(0, Math.max(n, now.filter(filled).length)) : [...now, ...Array.from({ length: n - now.length }, blank)]))
    setStep(2)
  }
  const filled = (r: Row) => !!(r.who || r.holder || r.name.trim() || Object.values(r.values).some((v) => !isEmptyValue(v)))
  const setRow = (key: number, patch: Partial<Row>) => setRows((now) => now.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  /** Put people on the empty rows first, then add rows for the rest. */
  const place = (list: Pasted[]) => {
    const queue = [...list]
    const put = (r: Row, { extra, who, holder }: Pasted): Row => ({ ...r, who, holder, values: extra && textField ? { ...r.values, [textField.slug]: extra } : r.values })
    const next = rows.map((r) => (!r.who && !r.holder && queue.length ? put(r, queue.shift()!) : r))
    const room = MAX - next.length
    if (queue.length > room) toast.error(tx('records:upToMAXRecordsAtA', { MAX, count: queue.length - room }))
    setRows([...next, ...queue.slice(0, room).map((p) => put(blank(), p))])
    setTool(null)
  }

  const save = useMutation({
    mutationFn: () => core.records.bulkCreate(recordType.id, {
      base_name: seats ? null : baseName.trim(), status,
      values: shared.filter((f) => !isEmptyValue(values[f.slug])).map((f) => ({ field_id: f.id, value: values[f.slug] })),
      rows: rows.map((r) => ({
        name: r.name.trim() || null, ...holderIds(byKey(r.who)), holder: r.who ? null : r.holder,
        values: perRow.filter((f) => !isEmptyValue(r.values[f.slug])).map((f) => ({ field_id: f.id, value: r.values[f.slug] })),
      })),
    }),
    onSuccess: (d) => {
      for (const k of ['records', 'record', 'records-summary', 'record-assignments', 'employee-overview', 'employee-holdings', 'shared-accounts', 'shared-account', 'typed-holders', 'free-licenses', 'seat-options', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] })
      toast.success(tx('records:countRecordsAddedToName', { count: d.created, name: recordType.name }))
      onSaved?.()
      onClose()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const create = () => {
    setError('')
    const gap = perRow.flatMap((f) => (f.required ? rows.map((r, i) => (isEmptyValue(r.values[f.slug]) && !(seats && f.id === sf.businessUnit?.id && r.who) ? tx('records:rowValueNameIsRequired', { value: i + 1, name: f.name }) : null)) : [])).find(Boolean)
    if (gap) { setError(gap); return }
    save.mutate()
  }

  const assigned = rows.filter((r) => r.who || r.holder).length
  const twice = new Set(rows.map((r) => r.who).filter((id, i, all) => id && all.indexOf(id) !== i))

  if (step === 1) {
    return (
      <Modal size="lg" title={tx('records:addSeveralToName', { name: recordType.name })} subtitle={tx('records:step1Of2WhatThey')} onClose={onClose} footer={<>
        <Button variant="ghost" className="mr-auto" onClick={onBack}><ArrowLeft className="h-4 w-4" />{tx('common:back')}</Button>
        <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
        <Button onClick={toStep2}>{seats ? tx('records:nextWhoGetsThem') : tx('records:nextEachRecord')}<ArrowRight className="h-4 w-4" /></Button>
      </>}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); toStep2() }}>
          <div className="grid gap-4 rounded-xl bg-gray-50 p-4 sm:grid-cols-2">
            <Field label={tx('records:howMany')} required hint={errors.__count ? undefined : seats ? tx('records:youCanAddOrRemoveSome') : undefined}>
              <Input autoFocus type="number" min={1} max={MAX} value={count} onChange={(e) => setCount(e.target.value)} />
              {errors.__count && <span className="block text-xs text-red-600">{errors.__count}</span>}
            </Field>
            <Field label={tx('common:status')}><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">{tx('common:active')}</option><option value="inactive">{tx('common:inactive')}</option><option value="pending">{tx('records:pending')}</option><option value="expired">{tx('common:expired')}</option></Select></Field>
            {!seats && <Field label={tx('common:name')} required className="sm:col-span-2" hint={tx('records:recordsAreCalledThisThen2')}>
              <Input value={baseName} onChange={(e) => setBaseName(e.target.value)} />{errors.__name && <span className="block text-xs text-red-600">{errors.__name}</span>}</Field>}
          </div>
          <p className="text-xs text-gray-500">{seats ? <Rich k="records:fillInWhatIsTheSame" c={{ b: <b /> }} /> : <Rich k="records:fillInWhatIsTheSame2" c={{ b: <b /> }} />}</p>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            {fields.map((f) => {
              const varies = each.has(f.slug)
              return (
                <div key={f.id} className={cn('min-w-0', f.field_type === 'long_text' && 'sm:col-span-2')}>
                  {varies ? <div className="space-y-1"><p className="text-sm font-medium">{f.name}</p><p className="flex h-10 items-center rounded-lg border border-dashed px-3 text-sm text-gray-400">{seats ? tx('records:filledInPerPerson') : tx('records:filledInPerRecord')}</p></div>
                    : <RecordFieldInput field={f} value={values[f.slug]} error={errors[f.slug]} onChange={(v) => setValues((x) => ({ ...x, [f.slug]: v }))} holders={holders} businessUnits={businessUnits} />}
                  <button type="button" onClick={() => setEach((s) => { const x = new Set(s); if (varies) x.delete(f.slug); else x.add(f.slug); return x })}
                    className="mt-1 text-xs text-primary hover:underline">{varies ? tx('records:useTheSameForAll') : tx('records:differentForEach')}</button>
                  {seats && f.id === sf.businessUnit?.id && !varies && <p className="text-xs text-gray-500">{tx('records:someoneWithExactlyOneUnitGets')}</p>}
                </div>
              )
            })}
          </div>
          <button type="submit" hidden />
        </form>
      </Modal>
    )
  }

  return (
    <Modal size="xl" title={tx('records:addSeveralToName', { name: recordType.name })} subtitle={seats ? tx('records:step2Of2WhoGets') : tx('records:step2Of2EachRecord')} onClose={onClose} footer={<>
      <Button variant="ghost" className="mr-auto" onClick={() => { setCount(String(rows.length)); setStep(1) }}><ArrowLeft className="h-4 w-4" />{tx('common:back')}</Button>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!rows.length} loading={save.isPending} onClick={create}>{tx('records:createCountRecords', { count: rows.length })}</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tx('records:errorNothingWasSaved', { error })}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-gray-600">{seats ? <><Rich k="records:assignedAssignedCountUnassigned" v={{ assigned, count: rows.length - assigned }} c={{ b: <b className="text-gray-900" /> }} /></> : tx('records:countRecords', { count: rows.length })}{productLabel && ` · ${productLabel}`}</p>
          {seats && <Button size="sm" variant="outline" onClick={() => setTool(tool === 'people' ? null : 'people')}><UsersRound className="h-4 w-4" />{tx('records:choosePeople')}</Button>}
          {seats && <Button size="sm" variant="outline" onClick={() => setTool(tool === 'paste' ? null : 'paste')}><ClipboardPaste className="h-4 w-4" />{tx('records:pasteAList')}</Button>}
          <Button size="sm" variant="outline" disabled={rows.length >= MAX} onClick={() => setRows([...rows, blank()])}><Plus className="h-4 w-4" />{tx('records:addRow')}</Button>
        </div>
        {tool === 'people' && <PickPeople holders={holders} taken={new Set(rows.map((r) => r.who))} onPick={(keys) => place(keys.map((who) => ({ who, holder: null })))} />}
        {tool === 'paste' && <PastePeople holders={holders} column={textField?.name} onPick={place} />}
        <ol className="divide-y rounded-xl border">
          {rows.map((r, i) => {
            const holder = r.who ? byKey(r.who)?.name ?? null : r.holder
            return (
              <li key={r.key} className="flex items-start gap-3 p-3">
                <span className="mt-2.5 w-6 shrink-0 text-right text-xs tabular-nums text-gray-400">{i + 1}</span>
                <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                  {seats ? (
                    <div className="min-w-0">
                      <Combobox options={people} value={r.who ?? r.holder} allowCustom placeholder={tx('records:unassigned')} searchPlaceholder={tx('records:searchNameEmailOrUnit')}
                        customLabel={(t) => <><Rich k="records:useValueNotInEitherList" v={{ value: t }} c={{ s: <span className="text-gray-400" /> }} /></>}
                        onChange={(v, custom) => setRow(r.key, custom ? { who: null, holder: v } : { who: v, holder: null })} />
                      <p className="mt-1 truncate text-xs text-gray-400">
                        {r.who && twice.has(r.who) ? <span className="text-amber-700">{tx('records:onThisListMoreThanOnce')}</span> : `${productLabel ?? recordType.name} - ${holder ?? NO_HOLDER}`}
                        {holder && <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setRow(r.key, { who: null, holder: null })}>{tx('common:clear')}</button>}
                      </p>
                    </div>
                  ) : <Input aria-label={tx('records:nameOfRecordValue', { value: i + 1 })} value={r.name} placeholder={i ? `${baseName.trim()} #${i + 1}` : baseName.trim()} onChange={(e) => setRow(r.key, { name: e.target.value })} />}
                  {perRow.map((f) => (
                    <div key={f.id} className="min-w-0 space-y-1">
                      <p className="text-xs text-gray-500">{f.name}{f.required && <span className="text-red-500"> *</span>}</p>
                      <RecordFieldInput bare field={f} value={r.values[f.slug] ?? (f.field_type === 'boolean' ? false : '')} onChange={(v) => setRow(r.key, { values: { ...r.values, [f.slug]: v } })} holders={holders} businessUnits={businessUnits} />
                    </div>
                  ))}
                </div>
                <button type="button" aria-label={tx('records:removeRowValue', { value: i + 1 })} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} className="press mt-1 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X className="h-4 w-4" /></button>
              </li>
            )
          })}
          {!rows.length && <li className="py-8 text-center text-sm text-gray-400">{seats ? tx('records:noRowsLeftAddOneOr') : tx('records:noRowsLeftAddOne')}</li>}
        </ol>
      </div>
    </Modal>
  )
}

/** Tick several people at once. */
function PickPeople({ holders, taken, onPick }: { holders: Holder[]; taken: Set<string | null>; onPick: (keys: string[]) => void }) {
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState('')
  const [ids, setIds] = useState<string[]>([])
  const units = [...new Set(holders.flatMap((e) => e.business_units))].sort()
  const needle = q.trim().toLowerCase()
  const shown = holders.filter((e) => !taken.has(e.key) && (!unit || e.business_units.includes(unit)) && (!needle || `${e.name} ${e.email ?? ''} ${e.shared ? 'shared' : ''}`.toLowerCase().includes(needle)))
  const all = shown.length > 0 && shown.every((e) => ids.includes(e.key))
  return (
    <div className="animate-pop-in space-y-3 rounded-xl border bg-gray-50 p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Input autoFocus aria-label={tx('records:searchPeople')} placeholder={tx('records:searchNameOrEmail')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label={tx('common:businessUnit')} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">{tx('records:allBusinessUnits')}</option>{units.map((u) => <option key={u} value={u}>{u}</option>)}</Select>
      </div>
      <ul className="grid max-h-56 gap-x-2 overflow-auto rounded-lg border bg-white p-1 sm:grid-cols-2">
        {shown.map((e) => (
          <li key={e.key}><label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={ids.includes(e.key)} onChange={() => setIds((x) => (x.includes(e.key) ? x.filter((y) => y !== e.key) : [...x, e.key]))} />
            <span className="min-w-0"><span className="block truncate text-gray-900">{e.name}</span><span className="block truncate text-xs text-gray-500">{[e.shared && tx('common:shared'), e.email, e.business_units.join(', ')].filter(Boolean).join(' · ')}</span></span>
          </label></li>
        ))}
        {!shown.length && <li className="px-3 py-6 text-center text-sm text-gray-400 sm:col-span-2">{tx('records:nobodyMatches')}</li>}
      </ul>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setIds(all ? ids.filter((id) => !shown.some((e) => e.key === id)) : [...new Set([...ids, ...shown.map((e) => e.key)])])}>{all ? tx('records:untickThese') : tx('records:tickAllCount', { count: shown.length })}</button>
        <Button size="sm" disabled={!ids.length} onClick={() => onPick(ids)}>{tx('records:addCount', { count: ids.length || '' })}</Button>
      </div>
    </div>
  )
}

type Pasted = { who: string | null; holder: string | null; extra?: string }

/** Paste names or emails (from a spreadsheet, or the Microsoft 365 admin centre) and match them to employees and shared accounts. */
function PastePeople({ holders, column, onPick }: { holders: Holder[]; column?: string; onPick: (list: Pasted[]) => void }) {
  const [text, setText] = useState('')
  const [keep, setKeep] = useState(true)
  const lines = [...new Set(text.split(/[\n;]+/).map((x) => x.trim()).filter(Boolean))]
  const found = lines.map((line) => {
    // A pasted row may hold several cells: an email or a full name in any of them is enough.
    const cells = [line, ...line.split(/[\t,]|[<>]/)].map((c) => c.trim().toLowerCase()).filter(Boolean)
    const byEmail = holders.filter((e) => e.email && cells.includes(e.email.toLowerCase()))
    const hits = byEmail.length ? byEmail : holders.filter((e) => cells.includes(e.name.toLowerCase()))
    // "Name, KEY-123": with exactly two cells, a second one holding a number (and no email) belongs in the other column.
    const parts = line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim())
    const extra = column && parts.length === 2 && parts[0] && /\d/.test(parts[1]) && !parts[1].includes('@') ? parts[1] : undefined
    return { line, extra, who: hits.length === 1 ? hits[0] : null, many: hits.length > 1 }
  })
  const missing = found.filter((f) => !f.who)
  const label = (f: { line: string; extra?: string }) => (f.extra ? f.line.slice(0, f.line.lastIndexOf(f.extra)).replace(/[\t, ]+$/, '') : f.line.split('\t')[0]).trim().slice(0, 200)
  const ready = keep ? found.length : found.length - missing.length
  return (
    <div className="animate-pop-in space-y-3 rounded-xl border bg-gray-50 p-3">
      <textarea autoFocus aria-label={tx('records:namesOrEmailsOnePerLine')} value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={column ? tx('records:oneNameOrEmailPerLine', { column }) : tx('records:oneNameOrEmailPerLine2')}
        className="block w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-gray-900 shadow-soft placeholder:text-gray-400 focus-visible:border-primary focus-visible:shadow-glow focus-visible:outline-none" />
      {lines.length > 0 && (
        <div className="space-y-2 text-sm">
          <p className="text-gray-600">{(found.some((f) => f.who?.shared)) ? <Rich k="records:countOfCount2MatchedCount3To" v={{ count: found.length - missing.length, count2: found.length, count3: found.filter((f) => f.who?.shared).length }} c={{ b: <b className="text-gray-900" /> }} /> : <Rich k="records:countOfCount2Matched" v={{ count: found.length - missing.length, count2: found.length }} c={{ b: <b className="text-gray-900" /> }} />}</p>
          {missing.length > 0 && <>
            <ul className="max-h-32 overflow-auto rounded-lg border bg-white px-3 py-1 text-xs text-gray-600">{missing.map((m) => <li key={m.line} className="py-1">{label(m)} <span className="text-amber-700">{m.many ? tx('records:matchesMoreThanOneHolder') : tx('records:isNotInEmployeesOrShared')}</span></li>)}</ul>
            <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" className="h-4 w-4 accent-primary" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{tx('records:addTheseAsTypedNamesAnyway')}</label>
          </>}
        </div>
      )}
      <div className="flex justify-end"><Button size="sm" disabled={!ready} onClick={() => onPick(found.filter((f) => f.who || keep).map((f) => ({ who: f.who?.key ?? null, holder: f.who ? null : label(f), extra: f.extra })))}>{tx('records:addReady', { ready: ready || '' })}</Button></div>
    </div>
  )
}
