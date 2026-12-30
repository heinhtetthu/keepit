import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ClipboardPaste, Copy, FileText, Plus, UsersRound, X } from 'lucide-react'
import { errorMessage, useApi } from '@workspace/core'
import api from '@/lib/api'
import Modal from '@/components/ui/modal'
import Avatar from '@/components/ui/avatar'
import Combobox, { type ComboOption } from '@/components/ui/combobox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import { seatFields } from '@/lib/seats'
import { cn } from '@/lib/utils'
import type { Employee, RecordField, RecordType } from '../types'
import DynamicForm, { RecordFieldInput, emptyFormValues, isEmptyValue } from './DynamicForm'

const MAX = 200

/** Adding to a record type starts with one question: one record, or several at once. */
export default function AddRecords({ recordType, onClose, onSaved }: { recordType: RecordType; onClose: () => void; onSaved?: () => void }) {
  const [mode, setMode] = useState<'ask' | 'one' | 'many'>('ask')
  if (mode === 'one') return <DynamicForm recordType={recordType} onClose={onClose} onSaved={onSaved} />
  if (mode === 'many') return <BulkRecords recordType={recordType} onBack={() => setMode('ask')} onClose={onClose} onSaved={onSaved} />
  const seats = !!seatFields(recordType).assignee
  const choices = [
    { id: 'one' as const, icon: <FileText className="h-5 w-5" />, title: 'One record', text: seats ? 'A single licence, seat or subscription for one person.' : 'Fill in the full form for a single record.' },
    { id: 'many' as const, icon: <Copy className="h-5 w-5" />, title: 'Several at once', text: seats ? 'Fill in the shared details once, then choose who gets each one. Good for a batch of licences.' : 'Fill in the shared details once, then what differs for each record.' },
  ]
  return (
    <Modal title={`Add to ${recordType.name}`} subtitle="How many are you adding?" onClose={onClose}>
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

interface Row { key: number; employee: number | null; holder: string | null; name: string; values: Record<string, unknown> }
let nextKey = 1
const blank = (): Row => ({ key: nextKey++, employee: null, holder: null, name: '', values: {} })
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
  const [each, setEach] = useState<Set<string>>(() => new Set(fields.filter(startsDifferent).map((f) => f.slug)))
  const [baseName, setBaseName] = useState('')
  const [status, setStatus] = useState('active')
  const [count, setCount] = useState('5')
  const [rows, setRows] = useState<Row[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [tool, setTool] = useState<'people' | 'paste' | null>(null)

  const { data: employees = [] } = useQuery<Employee[]>({ queryKey: ['employees'], queryFn: async () => (await api.get('/employees')).data })
  const { data: businessUnits } = useQuery<{ id: number; name: string; active: boolean }[]>({
    queryKey: ['business-units'], queryFn: async () => (await api.get('/business-units')).data, enabled: fields.some((f) => f.field_type === 'business_unit'),
  })
  const people: ComboOption[] = useMemo(() => employees.map((e) => ({
    value: String(e.id), label: e.name, sublabel: [e.email, e.business_units.join(', ')].filter(Boolean).join(' · ') || undefined,
    keywords: `${e.email ?? ''} ${e.business_units.join(' ')}`, leading: <Avatar name={e.name} size="sm" />,
  })), [employees])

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
    for (const f of shared) if (f.required && isEmptyValue(values[f.slug]) && !(seats && f.id === sf.businessUnit?.id)) bad[f.slug] = `${f.name} is required`
    if (!seats && !baseName.trim()) bad.__name = 'Name is required'
    if (!countOk) bad.__count = `Enter a number from 1 to ${MAX}`
    setErrors(bad)
    if (Object.keys(bad).length) return
    // Keep what was already paired when coming back to change the details.
    setRows((now) => (now.length > n ? [...now.filter(filled), ...now.filter((r) => !filled(r))].slice(0, Math.max(n, now.filter(filled).length)) : [...now, ...Array.from({ length: n - now.length }, blank)]))
    setStep(2)
  }
  const filled = (r: Row) => !!(r.employee || r.holder || r.name.trim() || Object.values(r.values).some((v) => !isEmptyValue(v)))
  const setRow = (key: number, patch: Partial<Row>) => setRows((now) => now.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  /** Put people on the empty rows first, then add rows for the rest. */
  const place = (list: Pasted[]) => {
    const queue = [...list]
    const put = (r: Row, { extra, ...who }: Pasted): Row => ({ ...r, ...who, values: extra && textField ? { ...r.values, [textField.slug]: extra } : r.values })
    const next = rows.map((r) => (!r.employee && !r.holder && queue.length ? put(r, queue.shift()!) : r))
    const room = MAX - next.length
    if (queue.length > room) toast.error(`Up to ${MAX} records at a time: ${queue.length - room} left out`)
    setRows([...next, ...queue.slice(0, room).map((p) => put(blank(), p))])
    setTool(null)
  }

  const save = useMutation({
    mutationFn: () => core.records.bulkCreate(recordType.id, {
      base_name: seats ? null : baseName.trim(), status,
      values: shared.filter((f) => !isEmptyValue(values[f.slug])).map((f) => ({ field_id: f.id, value: values[f.slug] })),
      rows: rows.map((r) => ({
        name: r.name.trim() || null, employee_id: r.employee, holder: r.employee ? null : r.holder,
        values: perRow.filter((f) => !isEmptyValue(r.values[f.slug])).map((f) => ({ field_id: f.id, value: r.values[f.slug] })),
      })),
    }),
    onSuccess: (d) => {
      for (const k of ['records', 'record', 'records-summary', 'record-assignments', 'employee-overview', 'employee-holdings', 'seat-options', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] })
      toast.success(`${d.created} record${d.created === 1 ? '' : 's'} added to ${recordType.name}`)
      onSaved?.()
      onClose()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const create = () => {
    setError('')
    const gap = perRow.flatMap((f) => (f.required ? rows.map((r, i) => (isEmptyValue(r.values[f.slug]) && !(seats && f.id === sf.businessUnit?.id && r.employee) ? `Row ${i + 1}: ${f.name} is required` : null)) : [])).find(Boolean)
    if (gap) { setError(gap); return }
    save.mutate()
  }

  const assigned = rows.filter((r) => r.employee || r.holder).length
  const twice = new Set(rows.map((r) => r.employee).filter((id, i, all) => id && all.indexOf(id) !== i))

  if (step === 1) {
    return (
      <Modal size="lg" title={`Add several to ${recordType.name}`} subtitle="Step 1 of 2: what they have in common" onClose={onClose} footer={<>
        <Button variant="ghost" className="mr-auto" onClick={onBack}><ArrowLeft className="h-4 w-4" />Back</Button>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button onClick={toStep2}>{seats ? 'Next: who gets them' : 'Next: each record'}<ArrowRight className="h-4 w-4" /></Button>
      </>}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); toStep2() }}>
          <div className="grid gap-4 rounded-xl bg-gray-50 p-4 sm:grid-cols-2">
            <Field label="How many?" required hint={errors.__count ? undefined : seats ? 'You can add or remove some in the next step' : undefined}>
              <Input autoFocus type="number" min={1} max={MAX} value={count} onChange={(e) => setCount(e.target.value)} />
              {errors.__count && <span className="block text-xs text-red-600">{errors.__count}</span>}
            </Field>
            <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="pending">Pending</option><option value="expired">Expired</option></Select></Field>
            {!seats && <Field label="Name" required className="sm:col-span-2" hint="Records are called this, then #2, #3 and so on, unless you name them in the next step">
              <Input value={baseName} onChange={(e) => setBaseName(e.target.value)} />{errors.__name && <span className="block text-xs text-red-600">{errors.__name}</span>}</Field>}
          </div>
          <p className="text-xs text-gray-500">Fill in what is the same for all of them. Switch a field to <b>Different for each</b> to fill it in per {seats ? 'person' : 'record'} next.</p>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            {fields.map((f) => {
              const varies = each.has(f.slug)
              return (
                <div key={f.id} className={cn('min-w-0', f.field_type === 'long_text' && 'sm:col-span-2')}>
                  {varies ? <div className="space-y-1"><p className="text-sm font-medium">{f.name}</p><p className="flex h-10 items-center rounded-lg border border-dashed px-3 text-sm text-gray-400">Filled in per {seats ? 'person' : 'record'}</p></div>
                    : <RecordFieldInput field={f} value={values[f.slug]} error={errors[f.slug]} onChange={(v) => setValues((x) => ({ ...x, [f.slug]: v }))} employees={employees} businessUnits={businessUnits} />}
                  <button type="button" onClick={() => setEach((s) => { const x = new Set(s); if (varies) x.delete(f.slug); else x.add(f.slug); return x })}
                    className="mt-1 text-xs text-primary hover:underline">{varies ? 'Use the same for all' : 'Different for each'}</button>
                  {seats && f.id === sf.businessUnit?.id && !varies && <p className="text-xs text-gray-500">Someone with exactly one unit gets their own.</p>}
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
    <Modal size="xl" title={`Add several to ${recordType.name}`} subtitle={seats ? 'Step 2 of 2: who gets each one' : 'Step 2 of 2: each record'} onClose={onClose} footer={<>
      <Button variant="ghost" className="mr-auto" onClick={() => { setCount(String(rows.length)); setStep(1) }}><ArrowLeft className="h-4 w-4" />Back</Button>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={!rows.length} loading={save.isPending} onClick={create}>Create {rows.length} record{rows.length === 1 ? '' : 's'}</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error} Nothing was saved.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-gray-600">{seats ? <><b className="text-gray-900">{assigned}</b> assigned, <b className="text-gray-900">{rows.length - assigned}</b> unassigned</> : `${rows.length} records`}{productLabel && ` · ${productLabel}`}</p>
          {seats && <Button size="sm" variant="outline" onClick={() => setTool(tool === 'people' ? null : 'people')}><UsersRound className="h-4 w-4" />Choose people</Button>}
          {seats && <Button size="sm" variant="outline" onClick={() => setTool(tool === 'paste' ? null : 'paste')}><ClipboardPaste className="h-4 w-4" />Paste a list</Button>}
          <Button size="sm" variant="outline" disabled={rows.length >= MAX} onClick={() => setRows([...rows, blank()])}><Plus className="h-4 w-4" />Add row</Button>
        </div>
        {tool === 'people' && <PickPeople employees={employees} taken={new Set(rows.map((r) => r.employee))} onPick={(ids) => place(ids.map((id) => ({ employee: id, holder: null })))} />}
        {tool === 'paste' && <PastePeople employees={employees} column={textField?.name} onPick={place} />}
        <ol className="divide-y rounded-xl border">
          {rows.map((r, i) => {
            const holder = r.employee ? employees.find((e) => e.id === r.employee)?.name ?? null : r.holder
            return (
              <li key={r.key} className="flex items-start gap-3 p-3">
                <span className="mt-2.5 w-6 shrink-0 text-right text-xs tabular-nums text-gray-400">{i + 1}</span>
                <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                  {seats ? (
                    <div className="min-w-0">
                      <Combobox options={people} value={r.employee ? String(r.employee) : r.holder} allowCustom placeholder="Unassigned" searchPlaceholder="Search name, email or unit"
                        customLabel={(t) => <>Use “{t}” <span className="text-gray-400">(not an employee)</span></>}
                        onChange={(v, custom) => setRow(r.key, custom ? { employee: null, holder: v } : { employee: v ? Number(v) : null, holder: null })} />
                      <p className="mt-1 truncate text-xs text-gray-400">
                        {r.employee && twice.has(r.employee) ? <span className="text-amber-700">On this list more than once</span> : `${productLabel ?? recordType.name} - ${holder ?? 'Unassigned'}`}
                        {holder && <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setRow(r.key, { employee: null, holder: null })}>Clear</button>}
                      </p>
                    </div>
                  ) : <Input aria-label={`Name of record ${i + 1}`} value={r.name} placeholder={i ? `${baseName.trim()} #${i + 1}` : baseName.trim()} onChange={(e) => setRow(r.key, { name: e.target.value })} />}
                  {perRow.map((f) => (
                    <div key={f.id} className="min-w-0 space-y-1">
                      <p className="text-xs text-gray-500">{f.name}{f.required && <span className="text-red-500"> *</span>}</p>
                      <RecordFieldInput bare field={f} value={r.values[f.slug] ?? (f.field_type === 'boolean' ? false : '')} onChange={(v) => setRow(r.key, { values: { ...r.values, [f.slug]: v } })} employees={employees} businessUnits={businessUnits} />
                    </div>
                  ))}
                </div>
                <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} className="press mt-1 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X className="h-4 w-4" /></button>
              </li>
            )
          })}
          {!rows.length && <li className="py-8 text-center text-sm text-gray-400">No rows left. Add one{seats && ' or choose people'}.</li>}
        </ol>
      </div>
    </Modal>
  )
}

/** Tick several people at once. */
function PickPeople({ employees, taken, onPick }: { employees: Employee[]; taken: Set<number | null>; onPick: (ids: number[]) => void }) {
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState('')
  const [ids, setIds] = useState<number[]>([])
  const units = [...new Set(employees.flatMap((e) => e.business_units))].sort()
  const needle = q.trim().toLowerCase()
  const shown = employees.filter((e) => !taken.has(e.id) && (!unit || e.business_units.includes(unit)) && (!needle || `${e.name} ${e.email ?? ''}`.toLowerCase().includes(needle)))
  const all = shown.length > 0 && shown.every((e) => ids.includes(e.id))
  return (
    <div className="animate-pop-in space-y-3 rounded-xl border bg-gray-50 p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Input autoFocus aria-label="Search people" placeholder="Search name or email…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label="Business unit" value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">All business units</option>{units.map((u) => <option key={u} value={u}>{u}</option>)}</Select>
      </div>
      <ul className="grid max-h-56 gap-x-2 overflow-auto rounded-lg border bg-white p-1 sm:grid-cols-2">
        {shown.map((e) => (
          <li key={e.id}><label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={ids.includes(e.id)} onChange={() => setIds((x) => (x.includes(e.id) ? x.filter((y) => y !== e.id) : [...x, e.id]))} />
            <span className="min-w-0"><span className="block truncate text-gray-900">{e.name}</span><span className="block truncate text-xs text-gray-500">{[e.email, e.business_units.join(', ')].filter(Boolean).join(' · ')}</span></span>
          </label></li>
        ))}
        {!shown.length && <li className="px-3 py-6 text-center text-sm text-gray-400 sm:col-span-2">Nobody matches.</li>}
      </ul>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setIds(all ? ids.filter((id) => !shown.some((e) => e.id === id)) : [...new Set([...ids, ...shown.map((e) => e.id)])])}>{all ? 'Untick these' : `Tick all ${shown.length}`}</button>
        <Button size="sm" disabled={!ids.length} onClick={() => onPick(ids)}>Add {ids.length || ''} {ids.length === 1 ? 'person' : 'people'}</Button>
      </div>
    </div>
  )
}

type Pasted = { employee: number | null; holder: string | null; extra?: string }

/** Paste names or emails (from a spreadsheet, or the Microsoft 365 admin centre) and match them to employees. */
function PastePeople({ employees, column, onPick }: { employees: Employee[]; column?: string; onPick: (list: Pasted[]) => void }) {
  const [text, setText] = useState('')
  const [keep, setKeep] = useState(true)
  const lines = [...new Set(text.split(/[\n;]+/).map((x) => x.trim()).filter(Boolean))]
  const found = lines.map((line) => {
    // A pasted row may hold several cells: an email or a full name in any of them is enough.
    const cells = [line, ...line.split(/[\t,]|[<>]/)].map((c) => c.trim().toLowerCase()).filter(Boolean)
    const byEmail = employees.filter((e) => e.email && cells.includes(e.email.toLowerCase()))
    const hits = byEmail.length ? byEmail : employees.filter((e) => cells.includes(e.name.toLowerCase()))
    // "Name, KEY-123": with exactly two cells, a second one holding a number (and no email) belongs in the other column.
    const parts = line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim())
    const extra = column && parts.length === 2 && parts[0] && /\d/.test(parts[1]) && !parts[1].includes('@') ? parts[1] : undefined
    return { line, extra, employee: hits.length === 1 ? hits[0] : null, many: hits.length > 1 }
  })
  const missing = found.filter((f) => !f.employee)
  const label = (f: { line: string; extra?: string }) => (f.extra ? f.line.slice(0, f.line.lastIndexOf(f.extra)).replace(/[\t, ]+$/, '') : f.line.split('\t')[0]).trim().slice(0, 200)
  const ready = keep ? found.length : found.length - missing.length
  return (
    <div className="animate-pop-in space-y-3 rounded-xl border bg-gray-50 p-3">
      <textarea autoFocus aria-label="Names or emails, one per line" value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={`One name or email per line, for example copied from a spreadsheet${column ? `\nAdd a second column for ${column}: name, value` : ''}`}
        className="block w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-gray-900 shadow-soft placeholder:text-gray-400 focus-visible:border-primary focus-visible:shadow-glow focus-visible:outline-none" />
      {lines.length > 0 && (
        <div className="space-y-2 text-sm">
          <p className="text-gray-600"><b className="text-gray-900">{found.length - missing.length}</b> of {found.length} matched to an employee</p>
          {missing.length > 0 && <>
            <ul className="max-h-32 overflow-auto rounded-lg border bg-white px-3 py-1 text-xs text-gray-600">{missing.map((m) => <li key={m.line} className="py-1">{label(m)} <span className="text-amber-700">{m.many ? 'matches more than one employee' : 'is not in Employees'}</span></li>)}</ul>
            <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" className="h-4 w-4 accent-primary" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Add these as typed names anyway</label>
          </>}
        </div>
      )}
      <div className="flex justify-end"><Button size="sm" disabled={!ready} onClick={() => onPick(found.filter((f) => f.employee || keep).map((f) => ({ employee: f.employee?.id ?? null, holder: f.employee ? null : label(f), extra: f.extra })))}>Add {ready || ''}</Button></div>
    </div>
  )
}
