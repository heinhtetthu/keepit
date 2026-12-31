import { tx, locale } from '@/i18n'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Banknote, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  CURRENCIES, currencyInfo, currencyLabel, errorMessage, keys, todayISO, useApi, useCurrency, type ExchangeRateEntry, writeDate } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import Combobox, { type ComboOption } from '@/components/ui/combobox'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import Modal from '@/components/ui/modal'
import { DataTable, TableToolbar, clientRows, filterField, useTableState, type Column } from '@/components/data-table'
import { cn } from '@/lib/utils'

/* Settings > Currency: default currency, daily exchange-rate history and a converter. */

const CURRENCY_OPTIONS: ComboOption[] = CURRENCIES.map((c) => ({
  value: c.code, label: `${c.code} - ${c.name}`, sublabel: c.symbol !== c.code ? c.symbol : undefined, keywords: c.symbol,
}))

/** Searchable picker over every ISO 4217 currency; stores the code. */
export function CurrencyPicker({ value, onChange, exclude = [], placeholder = tx('settings:chooseACurrency'), className }: {
  value: string | null; onChange: (code: string) => void; exclude?: string[]; placeholder?: string; className?: string
}) {
  const options = useMemo(() => {
    const list = CURRENCY_OPTIONS.filter((o) => !exclude.includes(o.value))
    // Keep a stored code that is no longer in the ISO list selectable.
    return value && !list.some((o) => o.value === value) ? [{ value, label: value }, ...list] : list
  }, [exclude, value])
  return <Combobox options={options} value={value} onChange={(v) => v && onChange(v)} placeholder={placeholder} searchPlaceholder={tx('settings:searchCodeNameOrSymbol')} className={className} />
}

function parseRate(text: string): number | null {
  const n = Number(text.replace(/[,\s]/g, ''))
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null
}

function fmtNumber(n: number) {
  if (!Number.isFinite(n)) return ''
  const abs = Math.abs(n)
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6
  return n.toLocaleString(locale(), { maximumFractionDigits: digits })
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
  if (!before) return <span className="text-xs text-gray-400">{tx('settings:firstEntry')}</span>
  const pct = ((now - before) / before) * 100
  if (Math.abs(pct) < 0.005) return <span className="text-xs text-gray-500">{tx('settings:noChange')}</span>
  return <span className={cn('text-xs font-medium', pct > 0 ? 'text-amber-700' : 'text-green-700')}>{pct > 0 ? '▲' : '▼'} {Math.abs(pct).toFixed(2)}%</span>
}

const fmtDay = (iso: string) => writeDate(new Date(`${iso}T00:00:00`), { day: 'numeric', month: 'short', year: 'numeric' })

/** Currency: default currency, current rates, a daily rate history and a converter. */
export default function CurrencySettings() {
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
    .then(() => { toast.success(tx('settings:defaultCurrencyIsNowDef', { def })); setDef(null); refresh() }).catch((e) => toast.error(errorMessage(e)))
  const remove = (r: RateEntry) => core.settings.deleteRate(r.id).then(() => { toast.success(tx('settings:currencyRateForFmtDayDeleted', { currency: r.currency, fmtDay: fmtDay(r.rate_date) })); refresh() }).catch((e) => toast.error(errorMessage(e)))

  const t = useTableState({ key: 'exchange-rates', defaultSort: 'rate_date', defaultOrder: 'desc', defaultColumns: ['currency', 'rate', 'change', 'note', 'created_by'] })
  const fields = useMemo(() => [filterField('currency', tx('common:currency'), 'select', codes), filterField('rate_date', tx('common:date'), 'date')], [codes.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const prevOf = (r: RateEntry) => { const list = byCode[r.currency] ?? []; return list[list.findIndex((x) => x.id === r.id) + 1]?.rate }
  const columns: Column<RateEntry>[] = [
    { id: 'rate_date', label: tx('common:date'), sort: 'rate_date', locked: true, render: (r) => <span className="tabular-nums">{fmtDay(r.rate_date)}</span> },
    { id: 'currency', label: tx('common:currency'), sort: 'currency', render: (r) => <span title={currencyLabel(r.currency)} className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold text-gray-700">{r.currency}</span> },
    { id: 'rate', label: tx('settings:rate'), sort: 'rate', render: (r) => <span className="tabular-nums">1 {r.currency} = <b className="font-semibold text-gray-900">{fmtNumber(r.rate)}</b> {r.base_currency}</span> },
    { id: 'change', label: tx('common:change'), render: (r) => <Change now={r.rate} before={prevOf(r)} /> },
    { id: 'note', label: tx('settings:note'), render: (r) => r.note || <span className="text-gray-400">-</span>, nowrap: false },
    { id: 'created_by', label: tx('settings:recordedBy'), sort: 'created_by', render: (r) => r.created_by || <span className="text-gray-400">-</span> },
  ]
  const view = clientRows(items, t, fields, (r, k) => (r as unknown as Record<string, unknown>)[k], (r) => `${r.currency} ${r.note ?? ''}`)

  return (
    <div className="space-y-4">
      <Card><CardContent className="flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-0 flex-1 max-sm:basis-[70%]">
          <p className="text-sm font-medium text-gray-900">{tx('settings:defaultCurrency')}</p>
          <p className="text-xs text-gray-500">{tx('settings:totalsAndReportsAreShownIn')}</p>
          <div className="mt-2 max-w-sm"><CurrencyPicker value={def ?? base} onChange={setDef} /></div>
          {def && def !== base && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">{tx('settings:ratesAreKeptPerDefaultCurrency', { def, base })}</p>}
        </div>
        {def && def !== base && <div className="flex gap-2"><Button variant="outline" onClick={() => setDef(null)}>{tx('common:cancel')}</Button><Button onClick={saveDefault}>{tx('settings:useDef', { def })}</Button></div>}
      </CardContent></Card>

      <Card><CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-gray-900">{tx('settings:currentRates')}</p>
            <p className="text-xs text-gray-500">{tx('settings:theLatestRateRecordedForEach')}</p>
          </div>
          <Button size="sm" onClick={() => setRecording(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" />{tx('settings:recordRates')}</Button>
        </div>
        {codes.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-8 text-center">
            <Banknote className="h-6 w-6 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">{tx('settings:noExchangeRatesYet')}</p>
            <p className="max-w-sm text-xs text-gray-500">{tx('settings:recordWhat1UnitOfA', { base })}</p>
            <Button size="sm" className="mt-2" onClick={() => setRecording(true)}><Plus className="h-3.5 w-3.5 sm:mr-1.5" />{tx('settings:recordTheFirstRate')}</Button>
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
                  <p className="mt-0.5 text-xs text-gray-400">{tx('settings:asOfFmtDay1BaseFmtNumber', { fmtDay: fmtDay(cur.rate_date), base, fmtNumber: fmtNumber(1 / cur.rate), value: c })}</p>
                </div>
              )
            })}
          </div>
        )}
        {codes.length > 0 && <Converter base={base} byCode={byCode} today={today} />}
      </CardContent></Card>

      {items.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-900">{tx('settings:rateHistory')}</p>
          <TableToolbar state={t} searchPlaceholder={tx('settings:currencyOrNote')} filterFields={fields} columns={columns} views={false} />
          <DataTable rows={view.rows} rowKey={(r) => r.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort} dense
            actions={(r) => (
              <div className="flex justify-end gap-0.5">
                <button className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900" title={tx('common:edit')} aria-label={tx('settings:editCurrencyRateForRateDate', { currency: r.currency, rate_date: r.rate_date })} onClick={() => setEditing(r)}><Pencil className="h-3.5 w-3.5" /></button>
                <button className="rounded-md p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600" title={tx('common:delete')} aria-label={tx('settings:deleteCurrencyRateForRateDate', { currency: r.currency, rate_date: r.rate_date })} onClick={() => remove(r)}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            )}
            pager={{ page: t.page, pages: view.pages, total: view.total, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('settings:rates') }} />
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
      toast.success(tx('settings:countRatesRecordedForFmtDay', { count: filled.length, fmtDay: fmtDay(day) })); onSaved(); onClose()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal title={tx('settings:recordExchangeRates')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={busy} onClick={save}>{busy ? tx('common:saving') : tx('settings:saveRates')}</Button>
    </>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tx('common:date')}><Input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} /></Field>
          <Field label={tx('settings:note')} hint={tx('settings:optionalEGBankOrSource')}><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={tx('settings:eGCBBankSellingRate')} /></Field>
        </div>
        <div className="space-y-2">
          <p className="text-xs text-gray-500">{tx('settings:fillInTheCurrenciesWhoseRate')}</p>
          {rows.map((r, i) => {
            const invalid = tried && bad.includes(r.code)
            return (
              <div key={r.code} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-12 rounded bg-gray-100 px-1.5 py-1 text-center text-xs font-semibold text-gray-700">{r.code}</span>
                <span className="whitespace-nowrap text-gray-600">1 {r.code} =</span>
                <Input inputMode="decimal" autoFocus={i === 0} className={cn('h-9 w-40 text-right tabular-nums', invalid && 'border-red-400')} aria-invalid={invalid}
                  placeholder={latest[r.code] ? fmtNumber(latest[r.code]) : '0.00'} value={r.text}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label={tx('settings:valueOf1CodeInBase', { code: r.code, base })} />
                <span className="text-gray-600">{base}</span>
                {latest[r.code] && !r.text && <button type="button" className="text-xs text-primary hover:underline" onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, text: String(latest[r.code]) } : x)))}>{tx('settings:sameAsLast')}</button>}
                {invalid && <span className="text-xs text-red-600">{tx('settings:enterANumberAbove0')}</span>}
                {!codes.includes(r.code) && <button type="button" className="ml-auto rounded p-1 text-gray-400 hover:text-red-600" aria-label={tx('settings:removeCode', { code: r.code })} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>}
              </div>
            )
          })}
          <div className="max-w-xs"><CurrencyPicker value={null} exclude={[base, ...rows.map((r) => r.code)]} placeholder={tx('settings:addACurrency')} onChange={(c) => setRows([...rows, { code: c, text: '' }])} /></div>
          {tried && !filled.length && <p className="text-xs text-red-600">{tx('settings:enterAtLeastOneRate')}</p>}
          {tried && day > today && <p className="text-xs text-red-600">{tx('settings:theDateCantBeInThe')}</p>}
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
      .then(() => { toast.success(tx('settings:rateUpdated')); onSaved(); onClose() }).catch((e) => toast.error(errorMessage(e)))
  }
  return (
    <Modal size="sm" title={tx('settings:editCurrencyRate', { currency: entry.currency })} onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button><Button onClick={save}>{tx('common:save')}</Button></>}>
      <div className="space-y-3">
        <Field label={tx('common:date')}><Input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label={tx('settings:n1CurrencyInBaseCurrency', { currency: entry.currency, base_currency: entry.base_currency })}>
          <Input inputMode="decimal" className={cn('text-right tabular-nums', tried && !n && 'border-red-400')} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {tried && !n && <p className="text-xs text-red-600">{tx('settings:enterANumberAbove02')}</p>}
        <Field label={tx('settings:note')}><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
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
      <p className="mb-2 text-xs font-medium text-gray-600">{tx('settings:converter')}</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Input className="h-8 w-28 text-right tabular-nums" inputMode="decimal" aria-label={tx('settings:amountToConvert')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div className="w-24"><Combobox compact options={codes.map((c) => ({ value: c, label: c }))} value={code} onChange={(v) => v && setCode(v)} /></div>
        <span className="text-gray-500">{tx('settings:on')}</span>
        <Input type="date" className="h-8 w-40" value={day} max={today} onChange={(e) => setDay(e.target.value)} aria-label={tx('settings:dateOfTheRate')} />
        <ArrowRight className="h-4 w-4 text-gray-400" />
        <span className="font-medium tabular-nums text-gray-900">
          {(!Number.isFinite(n) || !amount.trim()) ? entry ? tx('settings:enterAnAmount') : tx('settings:enterAnAmount') : entry ? `${fmtNumber(n * entry.rate)} ${base}` : tx('settings:noCodeRateOnOrBefore', { code })}
        </span>
        {entry && <span className="text-xs text-gray-400">{tx('settings:usingFmtDay', { fmtDay: fmtDay(entry.rate_date) })}</span>}
      </div>
    </div>
  )
}
