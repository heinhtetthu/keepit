import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Banknote, Check, KeyRound, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import {
  CURRENCIES, DEFAULT_SPEC_KEYS, currencyInfo, currencyLabel, errorMessage, formatSerial, keys, specLabel, todayISO, useApi, useCurrency, useReference, useSerialSettings, useTemplates,
  type ExchangeRateEntry, type ReferenceItem,
} from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import Combobox, { type ComboOption } from '@/components/ui/combobox'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import Modal from '@/components/ui/modal'
import { DataTable, TableToolbar, clientRows, filterField, useTableState, type Column } from '@/components/data-table'
import { cn } from '@/lib/utils'

export const LISTS: { kind: string; label: string }[] = [
  { kind: 'asset_type', label: 'Asset types' }, { kind: 'brand', label: 'Brands' }, { kind: 'location', label: 'Locations' },
  { kind: 'region', label: 'Regions' }, { kind: 'vendor', label: 'Vendors' },
]

/* Asset configuration sections, rendered inside Settings (pages/Settings.tsx). */

function useRefresh(key: readonly unknown[]) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: key })
}

export function RefList({ kind, label }: { kind: string; label: string }) {
  const core = useApi()
  const { data } = useReference()
  const refresh = useRefresh(keys.reference)
  const [name, setName] = useState('')
  const items: ReferenceItem[] = (data as Record<string, ReferenceItem[]> | undefined)?.[kind] ?? []
  const run = (p: Promise<unknown>, msg: string) => p.then(() => { toast.success(msg); refresh() }).catch((e) => toast.error(errorMessage(e)))
  return (
    <Card><CardHeader className="pb-2"><CardTitle className="text-base">{label}</CardTitle></CardHeader><CardContent className="space-y-2">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(core.reference.add(kind, name.trim()), 'Added').then(() => setName('')) }}>
        <Input placeholder={`Add ${label.toLowerCase().replace(/s$/, '')}`} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="outline" size="icon" aria-label="Add"><Plus className="h-4 w-4" /></Button>
      </form>
      <ul className="max-h-64 divide-y overflow-auto rounded border">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <input className="flex-1 rounded border-transparent bg-transparent px-1 hover:border-gray-200" defaultValue={i.name} aria-label={`Rename ${i.name}`}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== i.name && run(core.reference.update(kind, i.id, e.target.value.trim()), 'Renamed')} />
            <button className="text-gray-400 hover:text-red-600" aria-label={`Delete ${i.name}`} onClick={() => run(core.reference.remove(kind, i.id), 'Removed')}><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
        {!items.length && <li className="px-3 py-3 text-center text-xs text-gray-400">Empty</li>}
      </ul>
    </CardContent></Card>
  )
}

export function Templates() {
  const core = useApi()
  const { data: ref } = useReference()
  const { data: templates = [] } = useTemplates()
  const refresh = useRefresh(keys.templates)
  const [type, setType] = useState('')
  const [attrs, setAttrs] = useState<string[]>([])
  const [custom, setCustom] = useState('')
  useEffect(() => { setAttrs(templates.find((t) => t.asset_type === type)?.attributes ?? DEFAULT_SPEC_KEYS) }, [type, templates])
  return (
    <Card><CardContent className="space-y-3 p-4">
      <p className="text-sm text-gray-500">Choose which specification fields appear on the asset form for each type. Types without a template show all standard fields.</p>
      <Field label="Asset type"><Select value={type} onChange={(e) => setType(e.target.value)}><option value="">Choose…</option>{(ref?.asset_type ?? []).map((t) => <option key={t.id}>{t.name}</option>)}</Select></Field>
      {type && <>
        <div className="flex flex-wrap gap-2">
          {[...new Set([...DEFAULT_SPEC_KEYS, ...attrs])].map((k) => (
            <label key={k} className="inline-flex items-center gap-1.5 rounded border px-2 py-1 text-sm">
              <input type="checkbox" checked={attrs.includes(k)} onChange={() => setAttrs(attrs.includes(k) ? attrs.filter((a) => a !== k) : [...attrs, k])} />{specLabel(k)}
            </label>
          ))}
        </div>
        <div className="flex gap-2"><Input placeholder="Custom attribute (e.g. Color)" value={custom} onChange={(e) => setCustom(e.target.value)} /><Button variant="outline" disabled={!custom.trim()} onClick={() => { setAttrs([...attrs, custom.trim()]); setCustom('') }}>Add</Button></div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => core.assets.deleteTemplate(type).then(() => { toast.success('Template removed'); refresh() })}>Reset</Button>
          <Button onClick={() => core.assets.saveTemplate(type, attrs).then(() => { toast.success('Template saved'); refresh() }).catch((e) => toast.error(errorMessage(e)))}>Save</Button>
        </div>
      </>}
    </CardContent></Card>
  )
}

export function Serials() {
  const core = useApi()
  const { data: ref } = useReference()
  const { data: settings = [] } = useSerialSettings()
  const refresh = useRefresh(keys.serials)
  const [type, setType] = useState('')
  const current = settings.find((s) => s.asset_type === type)
  const [f, setF] = useState({ enabled: false, format: '', next_number: 1 })
  useEffect(() => { setF({ enabled: current?.enabled ?? false, format: current?.format ?? '', next_number: current?.next_number ?? 1 }) }, [current, type])
  return (
    <Card><CardContent className="space-y-3 p-4">
      <p className="text-sm text-gray-500">Generate product numbers for gear without a printed serial. Tokens: <code>{'{YY}'}</code> <code>{'{MM}'}</code> <code>{'{DD}'}</code> <code>{'{SEQ:4}'}</code> <code>{'{TYPE}'}</code>. Example <code>{'UPS-{YY}-{SEQ:4}'}</code>.</p>
      <Field label="Asset type"><Select value={type} onChange={(e) => setType(e.target.value)}><option value="">Choose…</option>{(ref?.asset_type ?? []).map((t) => <option key={t.id}>{t.name}</option>)}</Select></Field>
      {type && <>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />Enable auto numbers for {type}</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Format"><Input value={f.format} maxLength={40} onChange={(e) => setF({ ...f, format: e.target.value })} /></Field>
          <Field label="Next number"><Input type="number" min={1} value={f.next_number} onChange={(e) => setF({ ...f, next_number: Number(e.target.value) || 1 })} /></Field>
        </div>
        {f.format && <p className="text-sm">Preview: <b>{formatSerial(f.format, f.next_number, new Date(), type)}</b></p>}
        <div className="flex justify-end"><Button onClick={() => core.assets.saveSerialSetting(type, f).then(() => { toast.success('Saved'); refresh() }).catch((e) => toast.error(errorMessage(e)))}>Save</Button></div>
      </>}
      {settings.length > 0 && <ul className="divide-y rounded border text-sm">{settings.map((s) => <li key={s.asset_type} className="flex justify-between px-3 py-1.5"><span>{s.asset_type}</span><span className="text-gray-500">{s.enabled ? `${s.format} → ${s.preview}` : 'off'}</span></li>)}</ul>}
    </CardContent></Card>
  )
}

/* ------------------------------------------------------------------ currency */

const CURRENCY_OPTIONS: ComboOption[] = CURRENCIES.map((c) => ({
  value: c.code, label: `${c.code} - ${c.name}`, sublabel: c.symbol !== c.code ? c.symbol : undefined, keywords: c.symbol,
}))

/** Searchable picker over every ISO 4217 currency; stores the code. */
export function CurrencyPicker({ value, onChange, exclude = [], placeholder = 'Choose a currency', className }: {
  value: string | null; onChange: (code: string) => void; exclude?: string[]; placeholder?: string; className?: string
}) {
  const options = useMemo(() => {
    const list = CURRENCY_OPTIONS.filter((o) => !exclude.includes(o.value))
    // Keep a stored code that is no longer in the ISO list selectable.
    return value && !list.some((o) => o.value === value) ? [{ value, label: value }, ...list] : list
  }, [exclude, value])
  return <Combobox options={options} value={value} onChange={(v) => v && onChange(v)} placeholder={placeholder} searchPlaceholder="Search code, name or symbol" className={className} />
}

function parseRate(text: string): number | null {
  const n = Number(text.replace(/[,\s]/g, ''))
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null
}

function fmtNumber(n: number) {
  if (!Number.isFinite(n)) return ''
  const abs = Math.abs(n)
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6
  return n.toLocaleString(undefined, { maximumFractionDigits: digits })
}

type RateEntry = ExchangeRateEntry

/** Tiny trend line of a currency's recorded rates (oldest to newest). */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(' ')
  return <svg viewBox="0 0 100 30" className="h-7 w-24 text-primary" preserveAspectRatio="none" aria-hidden><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
}

function Change({ now, before }: { now: number; before?: number }) {
  if (!before) return <span className="text-xs text-gray-400">First entry</span>
  const pct = ((now - before) / before) * 100
  if (Math.abs(pct) < 0.005) return <span className="text-xs text-gray-500">No change</span>
  return <span className={cn('text-xs font-medium', pct > 0 ? 'text-amber-700' : 'text-green-700')}>{pct > 0 ? '▲' : '▼'} {Math.abs(pct).toFixed(2)}%</span>
}

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Currency: default currency, current rates, a daily rate history and a converter. */
export function Currency() {
  const core = useApi()
  const qc = useQueryClient()
  const { data } = useCurrency()
  const today = todayISO()
  const { data: hist } = useQuery({ queryKey: ['exchange-rates'], queryFn: () => core.settings.exchangeRates() })
  const refresh = () => { qc.invalidateQueries({ queryKey: keys.currency }); qc.invalidateQueries({ queryKey: ['exchange-rates'] }) }
  const [def, setDef] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [editing, setEditing] = useState<RateEntry | null>(null)
  const base = data?.default_currency ?? 'USD'
  const items = useMemo(() => hist?.items ?? [], [hist])
  const byCode = useMemo(() => {
    const m: Record<string, RateEntry[]> = {}
    for (const r of items) (m[r.currency] ??= []).push(r)   // newest first
    return m
  }, [items])
  const codes = Object.keys(byCode).sort()

  const saveDefault = () => def && core.settings.saveCurrency({ default_currency: def, rates: def === base ? data?.rates ?? {} : {} })
    .then(() => { toast.success(`Default currency is now ${def}`); setDef(null); refresh() }).catch((e) => toast.error(errorMessage(e)))
  const remove = (r: RateEntry) => core.settings.deleteRate(r.id).then(() => { toast.success(`${r.currency} rate for ${fmtDay(r.rate_date)} deleted`); refresh() }).catch((e) => toast.error(errorMessage(e)))

  const t = useTableState({ key: 'exchange-rates', defaultSort: 'rate_date', defaultOrder: 'desc', defaultColumns: ['currency', 'rate', 'change', 'note', 'created_by'] })
  const fields = useMemo(() => [filterField('currency', 'Currency', 'select', codes), filterField('rate_date', 'Date', 'date')], [codes.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const prevOf = (r: RateEntry) => { const list = byCode[r.currency] ?? []; return list[list.findIndex((x) => x.id === r.id) + 1]?.rate }
  const columns: Column<RateEntry>[] = [
    { id: 'rate_date', label: 'Date', sort: 'rate_date', locked: true, render: (r) => <span className="tabular-nums">{fmtDay(r.rate_date)}</span> },
    { id: 'currency', label: 'Currency', sort: 'currency', render: (r) => <span title={currencyLabel(r.currency)} className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold text-gray-700">{r.currency}</span> },
    { id: 'rate', label: 'Rate', sort: 'rate', render: (r) => <span className="tabular-nums">1 {r.currency} = <b className="font-semibold text-gray-900">{fmtNumber(r.rate)}</b> {r.base_currency}</span> },
    { id: 'change', label: 'Change', render: (r) => <Change now={r.rate} before={prevOf(r)} /> },
    { id: 'note', label: 'Note', render: (r) => r.note || <span className="text-gray-400">-</span>, nowrap: false },
    { id: 'created_by', label: 'Recorded by', sort: 'created_by', render: (r) => r.created_by || <span className="text-gray-400">-</span> },
  ]
  const view = clientRows(items, t, fields, (r, k) => (r as unknown as Record<string, unknown>)[k], (r) => `${r.currency} ${r.note ?? ''}`)

  return (
    <div className="space-y-4">
      <Card><CardContent className="flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-900">Default currency</p>
          <p className="text-xs text-gray-500">Totals and reports are shown in this currency. Every rate below says what 1 unit of another currency is worth in it.</p>
          <div className="mt-2 max-w-sm"><CurrencyPicker value={def ?? base} onChange={setDef} /></div>
          {def && def !== base && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Rates are kept per default currency. After switching to {def}, record new rates against {def}; the {base} history stays for when you switch back.</p>}
        </div>
        {def && def !== base && <div className="flex gap-2"><Button variant="outline" onClick={() => setDef(null)}>Cancel</Button><Button onClick={saveDefault}>Use {def}</Button></div>}
      </CardContent></Card>

      <Card><CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-gray-900">Current rates</p>
            <p className="text-xs text-gray-500">The latest rate recorded for each currency. Record a new one whenever the rate changes; older rates are kept.</p>
          </div>
          <Button size="sm" onClick={() => setRecording(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" />Record rates</Button>
        </div>
        {codes.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-8 text-center">
            <Banknote className="h-6 w-6 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">No exchange rates yet</p>
            <p className="max-w-sm text-xs text-gray-500">Record what 1 unit of a currency you pay in (for example USD) is worth in {base}. Costs in currencies without a rate are left out of converted totals.</p>
            <Button size="sm" className="mt-2" onClick={() => setRecording(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" />Record the first rate</Button>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {codes.map((c) => {
              const list = byCode[c]; const cur = list[0]
              return (
                <div key={c} className="card-hover rounded-xl border bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-500" title={currencyLabel(c)}>{c} · {currencyInfo(c)?.name ?? c}</span>
                    <Change now={cur.rate} before={list[1]?.rate} />
                  </div>
                  <div className="mt-1 flex items-end justify-between gap-2">
                    <p className="text-sm text-gray-700">1 {c} = <span className="text-lg font-semibold tabular-nums text-gray-900">{fmtNumber(cur.rate)}</span> {base}</p>
                    <Sparkline values={list.slice(0, 30).map((x) => x.rate).reverse()} />
                  </div>
                  <p className="mt-0.5 text-xs text-gray-400">As of {fmtDay(cur.rate_date)} · 1 {base} = {fmtNumber(1 / cur.rate)} {c}</p>
                </div>
              )
            })}
          </div>
        )}
        {codes.length > 0 && <Converter base={base} byCode={byCode} today={today} />}
      </CardContent></Card>

      {items.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-900">Rate history</p>
          <TableToolbar state={t} searchPlaceholder="Currency or note…" filterFields={fields} columns={columns} views={false} />
          <DataTable rows={view.rows} rowKey={(r) => r.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort} dense
            actions={(r) => (
              <div className="flex justify-end gap-0.5">
                <button className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900" title="Edit" aria-label={`Edit ${r.currency} rate for ${r.rate_date}`} onClick={() => setEditing(r)}><Pencil className="h-3.5 w-3.5" /></button>
                <button className="rounded-md p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600" title="Delete" aria-label={`Delete ${r.currency} rate for ${r.rate_date}`} onClick={() => remove(r)}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            )}
            pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: 'rates' }} />
        </div>
      )}

      {recording && <RecordRatesDialog base={base} codes={codes} latest={Object.fromEntries(codes.map((c) => [c, byCode[c][0].rate]))} today={today}
        onClose={() => setRecording(false)} onSaved={refresh} />}
      {editing && <EditRateDialog entry={editing} today={today} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  )
}

/** Record one day's rates for several currencies at once. Empty rows are skipped; errors show only after Save. */
function RecordRatesDialog({ base, codes, latest, today, onClose, onSaved }: {
  base: string; codes: string[]; latest: Record<string, number>; today: string; onClose: () => void; onSaved: () => void
}) {
  const core = useApi()
  const [day, setDay] = useState(today)
  const [rows, setRows] = useState<{ code: string; text: string }[]>(() => (codes.length ? codes : []).map((code) => ({ code, text: '' })))
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const filled = rows.filter((r) => r.text.trim())
  const bad = filled.filter((r) => parseRate(r.text) === null).map((r) => r.code)
  const save = async () => {
    setTried(true)
    if (!filled.length || bad.length || !day || day > today) return
    setBusy(true)
    try {
      for (const r of filled) await core.settings.recordRate({ currency: r.code, rate: parseRate(r.text)!, rate_date: day, note: note.trim() || null })
      toast.success(`${filled.length} rate${filled.length === 1 ? '' : 's'} recorded for ${fmtDay(day)}`); onSaved(); onClose()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Record exchange rates" onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save rates'}</Button>
    </>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date"><Input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} /></Field>
          <Field label="Note" hint="Optional, e.g. bank or source"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. CB Bank selling rate" /></Field>
        </div>
        <div className="space-y-2">
          <p className="text-xs text-gray-500">Fill in the currencies whose rate you have for this day. Leave the others empty.</p>
          {rows.map((r, i) => {
            const invalid = tried && bad.includes(r.code)
            return (
              <div key={r.code} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-12 rounded bg-gray-100 px-1.5 py-1 text-center text-xs font-semibold text-gray-700">{r.code}</span>
                <span className="whitespace-nowrap text-gray-600">1 {r.code} =</span>
                <Input inputMode="decimal" autoFocus={i === 0} className={cn('h-9 w-40 text-right tabular-nums', invalid && 'border-red-400')} aria-invalid={invalid}
                  placeholder={latest[r.code] ? fmtNumber(latest[r.code]) : '0.00'} value={r.text}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label={`Value of 1 ${r.code} in ${base}`} />
                <span className="text-gray-600">{base}</span>
                {latest[r.code] && !r.text && <button type="button" className="text-xs text-primary hover:underline" onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, text: String(latest[r.code]) } : x)))}>Same as last</button>}
                {invalid && <span className="text-xs text-red-600">Enter a number above 0</span>}
                {!codes.includes(r.code) && <button type="button" className="ml-auto rounded p-1 text-gray-400 hover:text-red-600" aria-label={`Remove ${r.code}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>}
              </div>
            )
          })}
          <div className="max-w-xs"><CurrencyPicker value={null} exclude={[base, ...rows.map((r) => r.code)]} placeholder="+ Add a currency" onChange={(c) => setRows([...rows, { code: c, text: '' }])} /></div>
          {tried && !filled.length && <p className="text-xs text-red-600">Enter at least one rate.</p>}
          {tried && day > today && <p className="text-xs text-red-600">The date can't be in the future.</p>}
        </div>
      </div>
    </Modal>
  )
}

function EditRateDialog({ entry, today, onClose, onSaved }: { entry: RateEntry; today: string; onClose: () => void; onSaved: () => void }) {
  const core = useApi()
  const [text, setText] = useState(String(entry.rate))
  const [day, setDay] = useState(entry.rate_date)
  const [note, setNote] = useState(entry.note ?? '')
  const [tried, setTried] = useState(false)
  const n = parseRate(text)
  const save = () => {
    setTried(true)
    if (!n || !day || day > today) return
    core.settings.updateRate(entry.id, { rate: n, rate_date: day, note: note.trim() || null })
      .then(() => { toast.success('Rate updated'); onSaved(); onClose() }).catch((e) => toast.error(errorMessage(e)))
  }
  return (
    <Modal size="sm" title={`Edit ${entry.currency} rate`} onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <div className="space-y-3">
        <Field label="Date"><Input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label={`1 ${entry.currency} in ${entry.base_currency}`}>
          <Input inputMode="decimal" className={cn('text-right tabular-nums', tried && !n && 'border-red-400')} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {tried && !n && <p className="text-xs text-red-600">Enter a number above 0.</p>}
        <Field label="Note"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

/** Convert an amount using the rate in effect on a chosen day. */
function Converter({ base, byCode, today }: { base: string; byCode: Record<string, RateEntry[]>; today: string }) {
  const codes = Object.keys(byCode).sort()
  const [amount, setAmount] = useState('100')
  const [code, setCode] = useState(codes[0])
  const [day, setDay] = useState(today)
  const entry = (byCode[code] ?? []).find((r) => r.rate_date <= day)
  const n = Number(amount.replace(/[,\s]/g, ''))
  return (
    <div className="rounded-lg bg-gray-50 p-3">
      <p className="mb-2 text-xs font-medium text-gray-600">Converter</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Input className="h-8 w-28 text-right tabular-nums" inputMode="decimal" aria-label="Amount to convert" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div className="w-24"><Combobox compact options={codes.map((c) => ({ value: c, label: c }))} value={code} onChange={(v) => v && setCode(v)} /></div>
        <span className="text-gray-500">on</span>
        <Input type="date" className="h-8 w-40" value={day} max={today} onChange={(e) => setDay(e.target.value)} aria-label="Date of the rate" />
        <ArrowRight className="h-4 w-4 text-gray-400" />
        <span className="font-medium tabular-nums text-gray-900">
          {!Number.isFinite(n) || !amount.trim() ? 'Enter an amount' : entry ? `${fmtNumber(n * entry.rate)} ${base}` : `No ${code} rate on or before this day`}
        </span>
        {entry && <span className="text-xs text-gray-400">using {fmtDay(entry.rate_date)}</span>}
      </div>
    </div>
  )
}

export function Alerts() {
  const core = useApi()
  const { data: bots = [] } = useQuery({ queryKey: ['telegram-bots'], queryFn: async () => (await api.get('/reminders/bots')).data as { id: number; name: string }[] })
  const { data } = useQuery({ queryKey: ['asset-alerts'], queryFn: core.settings.alerts })
  const [f, setF] = useState({ bot_id: null as number | null, days: 30 })
  const [preview, setPreview] = useState<string | null | undefined>(undefined)
  useEffect(() => { if (data) setF(data) }, [data])
  return (
    <Card><CardContent className="space-y-3 p-4">
      <p className="text-sm text-gray-500">Once a day the worker sends a Telegram digest of warranties and documents expiring soon and overdue borrows to every recipient of the chosen bot.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Telegram bot"><Select value={f.bot_id ?? ''} onChange={(e) => setF({ ...f, bot_id: e.target.value ? Number(e.target.value) : null })}><option value="">Off</option>{bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label="Look-ahead (days)"><Input type="number" min={1} max={365} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) || 30 })} /></Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => core.settings.previewAlerts().then((r) => setPreview(r.message))}>Preview</Button>
        <Button onClick={() => core.settings.saveAlerts(f).then(() => toast.success('Saved')).catch((e) => toast.error(errorMessage(e)))}>Save</Button>
      </div>
      {preview !== undefined && <pre className="whitespace-pre-wrap rounded bg-gray-50 p-3 text-xs">{preview ? preview.replace(/<\/?b>/g, '') : 'Nothing to report today.'}</pre>}
    </CardContent></Card>
  )
}

/* ------------------------------------------------------------------ AI provider */

type Provider = { id: string; label: string; base_url: string; models: string[] }
type AiSettings = { provider: string; provider_label: string; base_url: string; model: string; has_key: boolean; ready: boolean }
type ModelList = { models: string[]; source: 'live' | 'static'; message: string | null }

const PROVIDER_HINTS: Record<string, string> = {
  openai: 'GPT models', gemini: 'Gemini models', anthropic: 'Claude models', xai: 'Grok models', mistral: 'Mistral models',
  deepseek: 'DeepSeek chat and reasoner', groq: 'Fast open models', openrouter: 'Many providers, one key', custom: 'Any OpenAI-compatible URL',
}

export function AI() {
  const { data, refetch } = useQuery({ queryKey: ['ai-settings'], queryFn: async () => (await api.get('/settings/ai')).data as AiSettings })
  const { data: providers = [] } = useQuery({ queryKey: ['ai-providers'], queryFn: async () => (await api.get('/settings/ai/providers')).data as Provider[], staleTime: Infinity })
  const [provider, setProvider] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [key, setKey] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [models, setModels] = useState<ModelList | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  useEffect(() => {
    if (data) { setProvider(data.provider); setBaseUrl(data.provider === 'custom' ? data.base_url : ''); setModel(data.model); setKey(''); setReplacing(!data.has_key) }
  }, [data])

  const current = providers.find((p) => p.id === provider)
  const isCustom = provider === 'custom'
  const customUnsaved = isCustom && (data?.provider !== 'custom' || baseUrl.trim().replace(/\/+$/, '') !== data?.base_url)
  const pasted = key.trim()

  // Live model list for the chosen provider (debounced while a key is being pasted).
  useEffect(() => {
    if (!provider || customUnsaved) { setModels(null); return }
    let live = true
    const t = setTimeout(() => {
      setLoadingModels(true)
      api.post('/settings/ai/models', { provider, ...(pasted ? { api_key: pasted } : {}) })
        .then((r) => { if (live) setModels(r.data as ModelList) })
        .catch(() => { if (live) setModels(null) })
        .finally(() => { if (live) setLoadingModels(false) })
    }, pasted ? 600 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [provider, pasted, customUnsaved, reload])

  const modelOptions: ComboOption[] = useMemo(() => {
    const ids = models?.models.length ? models.models : current?.models ?? []
    const list = ids.map((m) => ({ value: m, label: m }))
    return model && !ids.includes(model) ? [{ value: model, label: model, sublabel: 'custom' }, ...list] : list
  }, [models, current, model])

  const choose = (id: string) => {
    if (id === provider) return
    const next = providers.find((p) => p.id === id)
    setProvider(id); setResult(null); setModels(null)
    setModel(id === data?.provider ? data.model : next?.models[0] ?? '')
    if (id === 'custom' && data?.provider === 'custom') setBaseUrl(data.base_url)
  }
  const body = () => ({ provider, base_url: isCustom ? baseUrl.trim() : '', model: model.trim(), ...(pasted ? { api_key: pasted } : {}) })
  const save = () => {
    setBusy('save')
    api.put('/settings/ai', body())
      .then(() => { toast.success('AI settings saved'); setKey(''); refetch() })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(null))
  }
  const removeKey = () => api.put('/settings/ai', { ...body(), api_key: '' })
    .then(() => { toast.success('API key removed'); refetch() }).catch((e) => toast.error(errorMessage(e)))
  const test = () => {
    setBusy('test'); setResult(null)
    api.post('/settings/ai/test', { provider, model: model.trim(), ...(pasted ? { api_key: pasted } : {}) })
      .then((r) => setResult(r.data))
      .catch((e) => setResult({ ok: false, message: errorMessage(e) }))
      .finally(() => setBusy(null))
  }
  const dirty = !!data && (provider !== data.provider || model.trim() !== data.model || !!pasted || (isCustom && customUnsaved))

  return (
    <Card><CardContent className="space-y-5 p-4">
      <p className="text-sm text-gray-500">Powers open-ended questions in the Ask Keepit assistant. Built-in answers work without it. Users need the <code>assistant.use</code> permission.</p>

      <div className="space-y-2">
        <p className="text-xs font-medium text-gray-600">Provider</p>
        <div role="radiogroup" aria-label="AI provider" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {providers.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={provider === p.id} onClick={() => choose(p.id)}
              className={cn('press flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left transition',
                provider === p.id ? 'border-primary bg-primary-soft ring-1 ring-primary' : 'bg-white hover:border-gray-300 hover:bg-gray-50')}>
              <span className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', provider === p.id ? 'border-primary bg-primary text-primary-foreground' : 'border-gray-300')}>
                {provider === p.id && <Check className="h-3 w-3" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-gray-900">{p.label}</span>
                <span className="block truncate text-[11px] text-gray-500">{PROVIDER_HINTS[p.id] ?? ''}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {isCustom && (
        <Field label="Base URL" hint="The OpenAI-compatible API root, ending before /chat/completions. Save it to load models and test.">
          <Input value={baseUrl} placeholder="https://llm.example.com/v1" onChange={(e) => setBaseUrl(e.target.value)} />
        </Field>
      )}

      {provider && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-gray-600">Model</span>
            {!customUnsaved && (
              <button type="button" className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-primary disabled:opacity-50" disabled={loadingModels} onClick={() => setReload((n) => n + 1)}>
                <RefreshCw className={cn('h-3 w-3', loadingModels && 'animate-spin')} />Refresh list
              </button>
            )}
          </div>
          <Combobox options={modelOptions} value={model || null} allowCustom onChange={(v) => setModel(v ?? '')}
            placeholder="Choose or type a model id" searchPlaceholder="Search or type a model id" emptyText="Type a model id to use it" />
          <p className="text-[11px] text-gray-400">
            {loadingModels ? 'Loading models from the provider…'
              : models?.source === 'live' ? `${models.models.length} models available to this key.`
                : models?.message ?? (customUnsaved ? 'Save the base URL to load models.' : 'Suggested models. You can also type any model id.')}
          </p>
        </div>
      )}

      {provider && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600">API key</span>
          {data?.has_key && !replacing ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 text-sm">
              <KeyRound className="h-4 w-4 text-gray-400" />
              <span className="flex-1 text-gray-700">A key is saved and encrypted. It is never shown again.</span>
              <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>Replace key</Button>
              <Button size="sm" variant="ghost" className="text-red-600" onClick={removeKey}>Remove</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Input type="password" autoComplete="off" spellCheck={false} aria-label="API key" placeholder={`Paste your ${current?.label.replace(/ \(.*\)$/, '') ?? ''} API key`}
                value={key} onChange={(e) => setKey(e.target.value)} />
              {data?.has_key && <Button variant="ghost" onClick={() => { setKey(''); setReplacing(false) }}>Cancel</Button>}
            </div>
          )}
        </div>
      )}

      {result && (
        <p role="status" className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', result.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
          {result.ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}{result.message}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn('inline-flex items-center gap-1.5 text-sm', data?.ready ? 'text-green-700' : 'text-gray-500')}>
          <span className={cn('h-2 w-2 rounded-full', data?.ready ? 'bg-green-500' : 'bg-gray-300')} />
          {data?.ready ? `Ready: ${data.provider_label}, ${data.model}` : 'Not configured'}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!!busy || !provider || !model.trim() || customUnsaved || (!pasted && !data?.has_key)} onClick={test}>
            {busy === 'test' ? 'Testing…' : 'Test connection'}
          </Button>
          <Button disabled={!!busy || !dirty || !provider || (isCustom && !baseUrl.trim())} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </CardContent></Card>
  )
}
